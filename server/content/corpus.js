'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadCorpusExtras() {
  const root = path.join(__dirname, '..', '..', 'js');
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'data-temples.js'), 'utf-8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'data-prayer.js'), 'utf-8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, 'data-fengshui.js'), 'utf-8'), sandbox);
  return {
    fengshui: {
      atlas: sandbox.window.FENGSHUI_ATLAS || null,
      matrix: sandbox.window.FENGSHUI_MATRIX || [],
      visitTips: sandbox.window.FENGSHUI_VISIT_TIPS || []
    },
    prayer: {
      etiquette: sandbox.window.PRAYER_ETIQUETTE || null,
      criteria: sandbox.window.PRAYER_CRITERIA || [],
      limitations: sandbox.window.PRAYER_LIMITATIONS || [],
      sources: sandbox.window.PRAYER_SOURCES || {}
    }
  };
}

const extras = loadCorpusExtras();

function getFengshuiData() {
  return extras.fengshui;
}

function getPrayerData() {
  return extras.prayer;
}

module.exports = {
  getFengshuiData,
  getPrayerData
};
