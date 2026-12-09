import { fonts } from './announcement-font-atlases';
import { configureAnnouncementFontSource } from './announcement-design-render-core';

configureAnnouncementFontSource(font => fonts[font]);
export * from './announcement-design-render-core';
