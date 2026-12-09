import { expect, it } from 'vitest';
import { buildDashboardPath, parseDashboardUrl } from '../src/lib/routing';
import { workspaceTaskIds, workspaceTasks } from '../src/lib/workspace-tasks';
import { relatedWorkspaceActions } from '../src/lib/related-workspaces';

const guildId = '100000000000000001';

it('round-trips every task through the same route parser used on refresh', () => {
  for (const id of workspaceTaskIds) {
    const { tab, query } = workspaceTasks[id];
    const url = new URL(buildDashboardPath({ guildId, tab, query }), 'https://intendant.example');
    expect(parseDashboardUrl(url.pathname, url.search)).toMatchObject({ guildId, tab, query });
  }
  expect(parseDashboardUrl('/app/servers/' + guildId + '/channel-directory', '?check=admin').query).toEqual({});
});

it('uses the same destinations in context as in Find', () => {
  expect(relatedWorkspaceActions('embeds')).toContainEqual({
    label: workspaceTasks.embedPermissions.label, tab: 'channel-directory', query: { channelCheck: 'canEmbed' },
  });
  expect(relatedWorkspaceActions('creator-hub')).toContainEqual({
    label: 'Open managed messages', tab: 'embeds', query: { studio: 'managed' },
  });
});

it('round-trips only a valid channel target on the directory route',()=>{
  const channelTarget='100000000000000902';
  const url=new URL(buildDashboardPath({guildId,tab:'channel-directory',query:{channelTarget}}),'https://intendant.example');
  expect(parseDashboardUrl(url.pathname,url.search)).toMatchObject({guildId,tab:'channel-directory',query:{channelTarget}});
  expect(parseDashboardUrl(url.pathname,'?channel=not-a-channel').query).toEqual({});
  expect(parseDashboardUrl('/app/servers/'+guildId+'/embeds',url.search).query).toEqual({});
});
