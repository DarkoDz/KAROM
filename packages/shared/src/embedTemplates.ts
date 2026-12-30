export type EmbedTemplateKey = 'WARNING' | 'TIMEOUT';

export interface EmbedTemplateField {
  name: string;
  value: string;
  inline: boolean;
}

export interface EmbedTemplate {
  id: string;
  serverId: string;
  templateKey: EmbedTemplateKey;
  enabled: boolean;
  colorHex: string;
  contentText: string;
  title: string;
  description: string;
  footerText: string;
  botName: string;
  botAvatarUrl: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  fields: EmbedTemplateField[];
  updatedAt: string;
}

export interface EmbedTemplateVariables {
  user?: string;
  case_number?: string;
  reason?: string;
  admin?: string;
  server?: string;
  duration?: string;
}

export const EMBED_TEMPLATE_VARIABLES = [
  '[user]',
  '[case_number]',
  '[reason]',
  '[admin]',
  '[server]',
  '[duration]',
] as const;

export function substituteEmbedVariables(
  input: string,
  vars: EmbedTemplateVariables
): string {
  if (!input) return '';
  return input
    .replace(/\[user\]/gi, vars.user ?? '')
    .replace(/\[case_number\]/gi, vars.case_number ?? '')
    .replace(/\[reason\]/gi, vars.reason ?? '')
    .replace(/\[admin\]/gi, vars.admin ?? '')
    .replace(/\[server\]/gi, vars.server ?? '')
    .replace(/\[duration\]/gi, vars.duration ?? '');
}

export function renderEmbedTemplate(
  template: Pick<
    EmbedTemplate,
    | 'colorHex'
    | 'contentText'
    | 'title'
    | 'description'
    | 'footerText'
    | 'botName'
    | 'botAvatarUrl'
    | 'imageUrl'
    | 'thumbnailUrl'
    | 'fields'
  >,
  vars: EmbedTemplateVariables
) {
  return {
    colorHex: template.colorHex,
    contentText: substituteEmbedVariables(template.contentText, vars),
    title: substituteEmbedVariables(template.title, vars),
    description: substituteEmbedVariables(template.description, vars),
    footerText: substituteEmbedVariables(template.footerText, vars),
    botName: substituteEmbedVariables(template.botName, vars),
    botAvatarUrl: template.botAvatarUrl,
    imageUrl: template.imageUrl,
    thumbnailUrl: template.thumbnailUrl,
    fields: template.fields.map((f) => ({
      name: substituteEmbedVariables(f.name, vars),
      value: substituteEmbedVariables(f.value, vars),
      inline: Boolean(f.inline),
    })),
  };
}
