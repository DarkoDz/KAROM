import test from 'node:test';
import assert from 'node:assert/strict';
import { renderEmbedTemplate } from '../embedTemplates.js';

test('renderEmbedTemplate substitutes all supported variables cleanly', () => {
  const rendered = renderEmbedTemplate(
    {
      colorHex: '#a855f7',
      contentText: 'Alert [user]',
      title: 'Case [case_number] in [server]',
      description: 'Reason: [reason] | Duration: [duration]',
      footerText: 'Moderator: [admin]',
      botName: 'League Sentinel',
      botAvatarUrl: null,
      imageUrl: 'https://media.giphy.com/test.gif',
      thumbnailUrl: null,
      fields: [{ name: 'Target', value: '[user]', inline: true }],
    },
    {
      user: '<@12345>',
      case_number: 'CASE-2026-00099',
      reason: 'Toxicity',
      admin: 'ModAlpha',
      server: 'AFL League',
      duration: '15m',
    }
  );

  assert.equal(rendered.contentText, 'Alert <@12345>');
  assert.equal(rendered.title, 'Case CASE-2026-00099 in AFL League');
  assert.equal(rendered.description, 'Reason: Toxicity | Duration: 15m');
  assert.equal(rendered.footerText, 'Moderator: ModAlpha');
  assert.equal(rendered.fields[0].value, '<@12345>');
});
