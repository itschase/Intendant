import type { CampaignBrief } from './campaign-briefs';

export const campaignDateExportables = (briefs: readonly CampaignBrief[]) =>
  briefs.filter(brief => !brief.archived && brief.launchDate).sort((a, b) => a.launchDate.localeCompare(b.launchDate));

export function moveCampaignMonth(month: string, step: number): string {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + step);
  return date.toISOString().slice(0, 7);
}

// eslint-disable-next-line no-control-regex -- iCalendar text cannot carry raw control characters.
const escapeText = (value: string) => value.replaceAll('\\', '\\\\').replace(/\r\n|[\r\n\u0000-\u001f\u007f]/g, '\\n')
  .replaceAll(';', '\\;').replaceAll(',', '\\,');

function foldLine(line: string): string {
  const encoder = new TextEncoder();
  let size = 0;
  let result = '';
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) {
      result += '\r\n ';
      size = 1;
    }
    result += char.length === 1 && char.charCodeAt(0) >= 0xd800 && char.charCodeAt(0) <= 0xdfff ? String.fromCharCode(0xfffd) : char;
    size += bytes;
  }
  return result;
}

export function buildCampaignCalendar(briefs: readonly CampaignBrief[], created: Date): string {
  const stamp = created.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const events = campaignDateExportables(briefs).flatMap(brief => [
    'BEGIN:VEVENT',
    'UID:' + brief.id + '@campaigns.intendant',
    'DTSTAMP:' + stamp,
    'DTSTART;VALUE=DATE:' + brief.launchDate.replaceAll('-', ''),
    'SUMMARY:' + escapeText(brief.bundle.title),
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ]);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Intendant//Campaign Briefs//EN', ...events, 'END:VCALENDAR']
    .map(foldLine).join('\r\n') + '\r\n';
}
