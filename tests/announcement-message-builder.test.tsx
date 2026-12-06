// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, expect, it } from 'vitest';
import { useState } from 'react';
import { AnnouncementMessageBuilder } from '../src/components/AnnouncementMessageBuilder';
import { defaultAnnouncementMessage } from '../shared/announcement-message';

beforeAll(()=>{Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:()=>undefined});});
afterEach(cleanup);

function ComposerFixture() {
  const [value, onChange] = useState(() => ({...defaultAnnouncementMessage('join'),mode:'classic' as const}));
  return <AnnouncementMessageBuilder value={value} onChange={next=>onChange({...next,mode:'classic'})}
    hasArtwork={false} variables={{ 'member.name':'Aster' }}/>;
}

it('replaces the selected message text and preserves an embed added while the picker held focus',async()=>{
  render(<ComposerFixture/>);
  const message=screen.getByRole<HTMLTextAreaElement>('textbox',{name:'Message text'});
  message.focus();
  fireEvent.change(message,{target:{value:'Hi placeholder, welcome!'}});
  message.setSelectionRange(3,14);
  fireEvent.select(message);
  const add=screen.getByRole('button',{name:'Add embed'});
  add.focus();
  fireEvent.click(add);
  expect(screen.getByRole('textbox',{name:'Embed title'})).toBeInTheDocument();
  await selectDisplayName();
  const insert=screen.getByRole('button',{name:'Insert variable'});
  insert.focus();
  fireEvent.click(insert);
  expect(message).toHaveValue('Hi {member.name}, welcome!');
  expect(screen.getByRole('textbox',{name:'Embed title'})).toBeInTheDocument();
  await waitFor(()=>expect(message).toHaveFocus());
  expect([message.selectionStart,message.selectionEnd]).toEqual([16,16]);
});

async function selectDisplayName() {
  const dropdown=screen.getByRole('combobox',{name:'Announcement variables'});
  dropdown.focus();
  fireEvent.keyDown(dropdown,{key:'ArrowDown'});
  fireEvent.keyDown(await screen.findByRole('option',{name:/Display name/}),{key:'Enter'});
  await waitFor(()=>expect(dropdown).toHaveFocus());
}

it('does not insert into a different field if the chosen field has been removed',async()=>{
  render(<ComposerFixture/>);
  const message=screen.getByRole<HTMLTextAreaElement>('textbox',{name:'Message text'});
  const original=message.value;
  fireEvent.click(screen.getByRole('button',{name:'Add embed'}));
  screen.getByRole('textbox',{name:'Embed title'}).focus();
  const remove=screen.getByRole('button',{name:'Remove embed 1'});
  remove.focus();
  fireEvent.click(remove);
  await selectDisplayName();
  fireEvent.click(screen.getByRole('button',{name:'Insert variable'}));
  expect(message).toHaveValue(original);
  expect(screen.getByText('Select a visible message field first.')).toBeInTheDocument();
});
