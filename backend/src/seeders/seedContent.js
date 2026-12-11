'use strict';
const fs = require('fs');
const path = require('path');
const ContentBlock = require('../models/ContentBlock');
const Banner = require('../models/Banner');
const { PAGES, HOME_SECTIONS, BANNERS, SETTINGS } = require('./data/contentData');
const { bannerSvg } = require('./svgArt');
const { slugify } = require('../utils/text');

const DIR = path.resolve(__dirname, '../../public/banners');

/** CMS content: only inserts missing blocks so admin edits are never overwritten by re-seeding. */
async function seedContent() {
  fs.mkdirSync(DIR, { recursive: true });
  const ops = [
    ...PAGES.map(([key, title, body]) => ({ updateOne: { filter: { kind: 'page', key }, update: { $setOnInsert: { kind: 'page', key, title, body, seo: { title: `${title} | ShopSphere`, description: body.replace(/[#\n]+/g, ' ').trim().slice(0, 150) } } }, upsert: true } })),
    ...HOME_SECTIONS.map(([key, sectionType, title, config], i) => ({ updateOne: { filter: { kind: 'home_section', key }, update: { $setOnInsert: { kind: 'home_section', key, sectionType, title, config, sortOrder: i } }, upsert: true } })),
    ...Object.entries(SETTINGS).map(([key, config]) => ({ updateOne: { filter: { kind: 'setting', key }, update: { $setOnInsert: { kind: 'setting', key, config } }, upsert: true } })),
  ];
  await ContentBlock.bulkWrite(ops);
  let banners = 0;
  for (const [i, b] of BANNERS.entries()) {
    const file = `${slugify(b.title)}.svg`;
    fs.writeFileSync(path.join(DIR, file), bannerSvg(...b.colors));
    const { colors, ...data } = b;
    // eslint-disable-next-line no-await-in-loop
    const r = await Banner.updateOne({ title: b.title }, { $setOnInsert: { ...data, image: `/static/banners/${file}`, sortOrder: i, theme: 'dark', isActive: true } }, { upsert: true });
    banners += r.upsertedCount;
  }
  return { pages: PAGES.length, sections: HOME_SECTIONS.length, bannersInserted: banners };
}

module.exports = seedContent;
require('./seedUtils').cli('content', seedContent, module);
