// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BannerPhotoEffects, BannerTypeControls } from '../src/components/BannerDesignControls';
import { bannerTextDefaults, photoDefaults } from '../shared/announcement-design';

afterEach(cleanup);
it('previews the actual local family for each font before selection',async()=>{
  const patch=vi.fn();
  Element.prototype.scrollIntoView??=()=>{};
  render(<BannerTypeControls prefix="Title" value={bannerTextDefaults} patch={patch} />);
  fireEvent.keyDown(screen.getByRole('combobox',{name:'Title font'}),{key:'Enter'});
  const option=await screen.findByRole('option',{name:'Pacifico'});
  expect(screen.getAllByRole('option')).toHaveLength(22);
  expect(within(option).getByText('Welcome')).toHaveStyle({fontFamily:'"Intendant Banner pacifico", "Intendant Banner sans", sans-serif'});
  expect(within(screen.getByRole('option',{name:'Oswald'})).getByText('CHASE')).toHaveStyle({fontFamily:'"Intendant Banner oswald", "Intendant Banner sans", sans-serif'});
  expect(patch).not.toHaveBeenCalled();
  fireEvent.keyDown(option,{key:'Enter'});
  expect(patch).toHaveBeenCalledWith({font:'pacifico',fontWeight:400});
});
it('shows distinct blur and darken controls and provides a one-click starting look',()=>{
  const patch=vi.fn();
  render(<BannerPhotoEffects value={photoDefaults} patch={patch} prefix="Background" />);
  fireEvent.keyDown(screen.getByRole('slider',{name:'Background blur'}),{key:'ArrowRight'});
  fireEvent.keyDown(screen.getByRole('slider',{name:'Background darken'}),{key:'End'});
  fireEvent.change(screen.getByRole('spinbutton',{name:'Darken (%)'}),{target:{value:'28'}});
  fireEvent.click(screen.getByRole('button',{name:'Cinematic'}));
  expect(patch).toHaveBeenNthCalledWith(1,{blur:1});
  expect(patch).toHaveBeenNthCalledWith(2,{darken:100});
  expect(patch).toHaveBeenNthCalledWith(3,{darken:28});
  expect(patch).toHaveBeenNthCalledWith(4,expect.objectContaining({darken:30,contrast:120,saturation:72}));
});
