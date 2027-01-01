import type { AiProvider } from '@league-mod/shared';
import type { AppEnv } from '../config/env.js';

export interface AiCompletionRequest {
  provider: AiProvider;
  model: string;
  customBaseUrl: string | null;
  systemPrompt: string;
  userPrompt: string;
  timeoutMs?: number;
}

export interface AiCompletionClient {
  completeJson(req: AiCompletionRequest): Promise<string>;
}

export class ProviderNotConfiguredError extends Error {
  constructor(provider: AiProvider) {
    super(`AI provider "${provider}" is not configured (missing API key in server environment).`);
    this.name = 'ProviderNotConfiguredError';
  }
}

export class LiveAiProviderClient implements AiCompletionClient {
  constructor(private readonly env: AppEnv) {}

  public async completeJson(req: AiCompletionRequest): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? 20_000);

    try {
      switch (req.provider) {
        case 'openai': {
          if (!this.env.openaiApiKey) throw new ProviderNotConfiguredError('openai');
          return await this.callOpenAiCompatible({
            baseUrl: 'https://api.openai.com/v1',
            apiKey: this.env.openaiApiKey,
            model: req.model,
            systemPrompt: req.systemPrompt,
            userPrompt: req.userPrompt,
            signal: controller.signal,
          });
        }
        case 'custom': {
          const base = (req.customBaseUrl || this.env.customAiBaseUrl || '').replace(/\/+$/, '');
          if (!this.env.customAiApiKey || !base) {
            throw new ProviderNotConfiguredError('custom');
          }
          return await this.callOpenAiCompatible({
            baseUrl: base,
            apiKey: this.env.customAiApiKey,
            model: req.model,
            systemPrompt: req.systemPrompt,
            userPrompt: req.userPrompt,
            signal: controller.signal,
          });
        }
        case 'gemini': {
          if (!this.env.geminiApiKey) throw new ProviderNotConfiguredError('gemini');
          return await this.callGemini({
            apiKey: this.env.geminiApiKey,
            model: req.model,
            systemPrompt: req.systemPrompt,
            userPrompt: req.userPrompt,
            signal: controller.signal,
          });
        }
        case 'groq': {
          if (!this.env.groqApiKey) throw new ProviderNotConfiguredError('groq');
          return await this.callOpenAiCompatible({
            baseUrl: 'https://api.groq.com/openai/v1',
            apiKey: this.env.groqApiKey,
            model: req.model,
            systemPrompt: req.systemPrompt,
            userPrompt: req.userPrompt,
            signal: controller.signal,
          });
        }
        case 'anthropic': {
          if (!this.env.anthropicApiKey) throw new ProviderNotConfiguredError('anthropic');
          return await this.callAnthropic({
            apiKey: this.env.anthropicApiKey,
            model: req.model,
            systemPrompt: req.systemPrompt,
            userPrompt: req.userPrompt,
            signal: controller.signal,
          });
        }
      }
    } finally {
      clearTimeout(timer);
    }
  }

  private async callOpenAiCompatible(params: {
    baseUrl: string;
    apiKey: string;
    model: string;
    systemPrompt: string;
    userPrompt: string;
    signal: AbortSignal;
  }): Promise<string> {
    const res = await fetch(`${params.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: params.model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
      }),
      signal: params.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`OpenAI-compatible API error (${res.status}): ${text.slice(0, 300)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('AI provider returned empty completion content');
    return content;
  }

  private async callGemini(params: {
    apiKey: string;
    model: string;
    systemPrompt: string;
    userPrompt: string;
    signal: AbortSignal;
  }): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      params.model
    )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: params.userPrompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
      signal: params.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Gemini API error (${res.status}): ${text.slice(0, 300)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error('Gemini returned empty response text');
    return text;
  }

  private async callAnthropic(params: {
    apiKey: string;
    model: string;
    systemPrompt: string;
    userPrompt: string;
    signal: AbortSignal;
  }): Promise<string> {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': params.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: params.model,
        max_tokens: 800,
        temperature: 0.1,
        system: params.systemPrompt,
        messages: [{ role: 'user', content: params.userPrompt }],
      }),
      signal: params.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Anthropic API error (${res.status}): ${text.slice(0, 300)}`);
    }

    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text = data.content?.find((c) => c.type === 'text')?.text;
    if (!text) throw new Error('Anthropic returned empty text content');
    return text;
  }
}
