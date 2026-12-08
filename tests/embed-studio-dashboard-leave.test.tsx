// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import App from '../src/App';
import { FixturePreviewAdapter } from '../src/fixture/fixture-adapter';
import { FIXTURE_GUILDS } from '../src/fixture/fixture-data';
import { AdapterError } from '../src/lib/data-adapter';

const [alder,birch]=FIXTURE_GUILDS;
const embedsPath=(id=alder.id)=>'/app/servers/'+id+'/embeds';
const overviewPath='/app/servers/'+alder.id+'/overview';
const content=()=>screen.getByRole('textbox',{name:'Message content above embeds'}) as HTMLTextAreaElement;
const leave=async()=>within(await screen.findByRole('alertdialog',{name:'Leave Embed Studio?'}));
const navigate=async(name:string)=>await screen.findByRole('button',{name});
beforeAll(()=>{
  window.matchMedia=vi.fn((media:string)=>({matches:false,media,onchange:null,
    addListener:vi.fn(),removeListener:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn(),dispatchEvent:vi.fn()}));
  Element.prototype.scrollIntoView ??= vi.fn();
  HTMLElement.prototype.hasPointerCapture ??= vi.fn(()=>false);
  HTMLElement.prototype.releasePointerCapture ??= vi.fn();
});
afterEach(()=>{cleanup();localStorage.clear();sessionStorage.clear();history.replaceState({},'', '/');vi.restoreAllMocks();});

async function open(adapter=new FixturePreviewAdapter('dual_operator','normal')) {
  history.replaceState({},'',embedsPath());
  render(<App adapter={adapter}/>);
  await screen.findByRole('textbox',{name:'Message content above embeds'}, { timeout: 5000 });
  return adapter;
}
async function editDraft() {
  fireEvent.change(content(),{target:{value:'My unsaved dashboard draft'}});
  await screen.findByRole('region',{name:'Unsaved drafts'});
}
const confirm=async()=>fireEvent.click((await leave()).getByRole('button',{name:'Leave and discard edits'}));

it('protects a dirty Studio when using actual sidebar navigation, but leaves clean and same-editor navigation alone',async()=>{
  const adapter=await open();
  const save=vi.spyOn(adapter,'updateEmbedTemplate');
  const send=vi.spyOn(adapter,'publishEmbedToDiscord');
  fireEvent.click(await navigate('Overview'));
  await waitFor(()=>expect(location.pathname).toBe(overviewPath));
  expect(screen.queryByRole('alertdialog',{name:'Leave Embed Studio?'})).not.toBeInTheDocument();
  fireEvent.click(await navigate('Embed Studio'));
  await screen.findByRole('textbox',{name:'Message content above embeds'}, { timeout: 5000 });
  const saved=content().value;
  await editDraft();
  fireEvent.click(await navigate('Embed Studio'));
  expect(screen.queryByRole('alertdialog',{name:'Leave Embed Studio?'})).not.toBeInTheDocument();
  expect(content()).toHaveValue('My unsaved dashboard draft');

  const action=await navigate('Overview');
  action.focus();
  fireEvent.click(action);
  const dialog=await leave();
  expect(dialog.getByText(/Going to Overview discards one unsaved draft/)).toBeInTheDocument();
  const cancel=dialog.getByRole('button',{name:'Keep editing'});
  expect(cancel).toHaveFocus();
  expect(location.pathname).toBe(embedsPath());
  fireEvent.click(cancel);
  await waitFor(()=>expect(action).toHaveFocus());
  expect(content()).toHaveValue('My unsaved dashboard draft');
  fireEvent.click(action);
  await confirm();
  await waitFor(()=>expect(location.pathname).toBe(overviewPath));
  fireEvent.click(await navigate('Embed Studio'));
  await waitFor(()=>expect(content()).toHaveValue(saved));
  expect(save).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it('waits for confirmation before switching guilds, and leaves the next guild clean',async()=>{
  await open();
  await editDraft();
  const choose=async()=>{
    const picker=screen.getByRole('combobox',{name:'Server'});
    picker.focus();
    fireEvent.keyDown(picker,{key:'ArrowDown'});
    fireEvent.keyDown(await screen.findByRole('option',{name:birch.name}),{key:'Enter'});
  };
  await choose();
  expect(location.pathname).toBe(embedsPath());
  fireEvent.click((await leave()).getByRole('button',{name:'Keep editing'}));
  expect(content()).toHaveValue('My unsaved dashboard draft');
  await choose();
  await confirm();
  await waitFor(()=>expect(location.pathname).toBe(embedsPath(birch.id)));
  expect(screen.queryByRole('region',{name:'Unsaved drafts'})).not.toBeInTheDocument();
  fireEvent.click(await navigate('Overview'));
  expect(screen.queryByRole('alertdialog',{name:'Leave Embed Studio?'})).not.toBeInTheDocument();
});

it('guards the wordmark but does not intercept browser history',async()=>{
  await open();
  await editDraft();
  fireEvent.click(screen.getAllByRole('link',{name:'Intendant home'})[0]);
  await leave();
  expect(location.pathname).toBe(embedsPath());
  await act(async()=>{
    history.replaceState({},'',overviewPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(location.pathname).toBe(overviewPath);
  expect(screen.queryByRole('alertdialog',{name:'Leave Embed Studio?'})).not.toBeInTheDocument();
  expect(screen.queryByRole('textbox',{name:'Message content above embeds'})).not.toBeInTheDocument();
});

it('dismisses a pending prompt when the existing server read reports access revocation',async()=>{
  const adapter=await open();
  await editDraft();
  let deny!:(error:Error)=>void;
  vi.spyOn(adapter,'getEmbedsWorkspace').mockImplementation(()=>new Promise((_resolve,reject)=>{deny=reject;}));
  fireEvent.click(await navigate('Refresh'));
  fireEvent.click(await navigate('Overview'));
  await leave();
  await act(async()=>deny(new AdapterError(403,'GUILD_ACCESS_DENIED','Access to this server was revoked.')));
  expect(await screen.findByText('Access to this server was revoked.')).toBeInTheDocument();
  expect(screen.queryByRole('alertdialog',{name:'Leave Embed Studio?'})).not.toBeInTheDocument();
  expect(screen.queryByRole('textbox',{name:'Message content above embeds'})).not.toBeInTheDocument();
});

it('does not route sign-out through the unsaved draft confirmation',async()=>{
  const adapter=new FixturePreviewAdapter('dual_operator','normal');
  Object.defineProperty(adapter,'mode',{value:'live'});
  const signOut=vi.spyOn(adapter,'signOut').mockResolvedValue();
  const fetcher=vi.fn(async()=>{throw new Error('Unexpected network call in fixture.');});
  vi.stubGlobal('fetch',fetcher);
  try {
    await open(adapter);
    await editDraft();
    const account=document.querySelector('[data-slot="dropdown-menu-trigger"]')!;
    fireEvent.pointerDown(account,{button:0,ctrlKey:false});
    fireEvent.click(account);
    fireEvent.click(await screen.findByRole('menuitem',{name:'Sign out or switch account'}));
    await waitFor(()=>expect(location.pathname).toBe('/'));
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog',{name:'Leave Embed Studio?'})).not.toBeInTheDocument();
    expect(fetcher).not.toHaveBeenCalled();
  } finally {vi.unstubAllGlobals();}
});
it('opens Social Alerts through the sidebar after Studio without loading Social data before navigation', async () => {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const fetchSocial = vi.spyOn(adapter, 'getSocialWorkspace');
  await open(adapter);
  expect(fetchSocial).not.toHaveBeenCalled();
  fireEvent.click(await navigate('Social Alerts'));
  await screen.findByRole('heading', { name: 'Alert delivery history' }, { timeout: 5000 });
  expect(fetchSocial).toHaveBeenCalledExactlyOnceWith(alder.id);
  expect(location.pathname).toBe('/app/servers/' + alder.id + '/social');
});

it('loads Social Alerts from a direct server URL', async () => {
  history.replaceState({}, '', '/app/servers/' + alder.id + '/social');
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const fetchStudio = vi.spyOn(adapter, 'getEmbedsWorkspace');
  render(<App adapter={adapter} />);
  expect(await screen.findByRole('heading', { name: 'Alert delivery history' }, { timeout: 5000 })).toBeVisible();
  expect(fetchStudio).not.toHaveBeenCalled();
});

it('opens Appearance and loads sender options without fetching the Studio workspace', async () => {
  const adapter = new FixturePreviewAdapter('dual_operator', 'normal');
  const readAppearance = vi.spyOn(adapter, 'getGuildAppearance');
  const readStudio = vi.spyOn(adapter, 'getEmbedsWorkspace');
  history.replaceState({}, '', '/app/servers/' + alder.id + '/appearance');

  render(<App adapter={adapter} />);

  expect(await screen.findByRole('combobox', { name: 'Default webhook' }, { timeout: 3000 })).toBeVisible();
  expect(readAppearance).toHaveBeenCalledExactlyOnceWith(alder.id);
  expect(readStudio).not.toHaveBeenCalled();
  expect((await readAppearance.mock.results[0].value).webhookOptions).toEqual([
    { id: 'wh_alder_managed_1', name: 'Alder Broadcast' },
  ]);
});
