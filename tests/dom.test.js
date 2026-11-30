// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// updateRows keeps unchanged rows' elements. Run with: node --test tests/*.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { read } = require('./helpers');

// Just enough DOM: a container of nodes, and a template that parses one
// element per <i>...</i>
class Element {
  constructor(markup) {
    this.markup = markup;
    this.parent = null;
  }

  remove() {
    if (this.parent) this.parent.childNodes.splice(this.parent.childNodes.indexOf(this), 1);
    this.parent = null;
  }

  get nextSibling() {
    const siblings = this.parent.childNodes;
    return siblings[siblings.indexOf(this) + 1] || null;
  }
}

function container() {
  return {
    childNodes: [],
    moves: 0,
    get firstChild() { return this.childNodes[0] || null; },
    insertBefore(node, before) {
      node.remove();
      this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node);
      node.parent = this;
      this.moves++;
    }
  };
}

function load() {
  const parsed = [];
  const document = {
    createElement: () => ({
      set innerHTML(text) {
        parsed.push(text);
        this.content = { children: text.match(/<i>.*?<\/i>/g).map(markup => new Element(markup)) };
      }
    })
  };
  const context = vm.createContext({ document });
  vm.runInContext(read('js/dom.js'), context);
  return { updateRows: context.updateRows, replaceRow: context.replaceRow, parsed };
}

const row = (key, text = key) => ({ key, html: `<i>${text}</i>` });
const shown = list => list.childNodes.map(node => node.markup).join('');

test('updateRows parses only new and changed rows, and reuses the rest', () => {
  const { updateRows, parsed } = load();
  const list = container();
  updateRows(list, [row('a'), row('b'), row('c')]);
  assert.equal(shown(list), '<i>a</i><i>b</i><i>c</i>');
  const [a, b, c] = list.childNodes;

  parsed.length = 0;
  updateRows(list, [row('a'), row('b', 'changed'), row('c')]);
  assert.deepEqual(parsed, ['<i>changed</i>']);
  assert.equal(list.childNodes[0], a);
  assert.notEqual(list.childNodes[1], b);
  assert.equal(list.childNodes[2], c);

  parsed.length = 0;
  updateRows(list, [row('a'), row('b', 'changed'), row('c')]);
  assert.deepEqual(parsed, [], 'nothing changed, nothing parsed');
});

test('updateRows follows any new order, and a row leaving moves nothing else', () => {
  const { updateRows } = load();
  const list = container();
  updateRows(list, ['a', 'b', 'c', 'd'].map(key => row(key)));
  const [, b, c, d] = list.childNodes;

  list.moves = 0;
  updateRows(list, ['b', 'c', 'd'].map(key => row(key)));
  assert.deepEqual(list.childNodes, [b, c, d]);
  assert.equal(list.moves, 0);

  updateRows(list, ['d', 'b', 'c'].map(key => row(key)));
  assert.equal(shown(list), '<i>d</i><i>b</i><i>c</i>');
});

test('rows out of view keep their elements, and go back after a message took the list', () => {
  const { updateRows, parsed } = load();
  const list = container();
  updateRows(list, [row('a'), row('b')]);
  const [a, b] = list.childNodes;
  updateRows(list, [row('b')]);
  [...list.childNodes].forEach(node => node.remove()); // innerHTML = a message
  list.childNodes.push(Object.assign(new Element('<p>'), { parent: list }));

  parsed.length = 0;
  updateRows(list, [row('a'), row('b')]);
  assert.deepEqual(parsed, []);
  assert.deepEqual(list.childNodes, [a, b]);
});

test('a repeated key still shows every row', () => {
  const { updateRows } = load();
  const list = container();
  updateRows(list, [row('a', 'one'), row('a', 'two')]);
  assert.equal(shown(list), '<i>one</i><i>two</i>');
});

test('rows long out of view are let go once there are many', () => {
  const { updateRows, parsed } = load();
  const list = container();
  const many = Array.from({ length: 1100 }, (_, n) => row(`k${n}`));
  updateRows(list, many);
  updateRows(list, [row('other')]);
  parsed.length = 0;
  updateRows(list, [many[0]]);
  assert.deepEqual(parsed, ['<i>k0</i>'], 'parsed again: it had been let go');
});

test('a poster that fails in a search row or a whole-list row asks for a replacement', () => {
  const calls = [];
  const context = vm.createContext({ Library: { get: () => undefined } });
  vm.runInContext(`${read('js/posters.js')}\nthis.Posters = Posters;`, context);
  const { Posters } = context;
  Posters.standIn = () => ({});
  // Through the page's hooks: posters.js knows no view
  Posters.on = { searchRowFailed: () => calls.push('search'), listRowFailed: key => calls.push(`list:${key}`), picturesChanged() {} };

  // Like a real element: once replaced it has no ancestors to find
  const image = ancestors => ({
    tagName: 'IMG', src: 'https://example.com/a.jpg', getAttribute: () => 'https://example.com/a.jpg',
    closest(selector) { return ancestors[selector] || null; },
    replaceWith() { ancestors = {}; }
  });
  Posters.failed(image({ '.result': {} }));
  Posters.failed(image({ '[data-list-key]': { dataset: { listKey: 'tt0000001' } } }));
  assert.deepEqual(calls, ['search', 'list:tt0000001']);
});

test('a row redrawn on its own stays in the cache, so the next redraw keeps it', () => {
  const { updateRows, replaceRow, parsed } = load();
  const list = container();
  updateRows(list, [row('a'), row('b')]);
  replaceRow(list, 'a', list.childNodes[0], '<i>A2</i>');
  const redrawn = list.childNodes[0];
  assert.equal(shown(list), '<i>A2</i><i>b</i>');
  const before = parsed.length;
  updateRows(list, [row('a', 'A2'), row('b')]);
  assert.equal(parsed.length, before, 'nothing parsed again');
  assert.equal(list.childNodes[0], redrawn, 'the redrawn element, not the one cached before it');

  // Removed on its own, it's gone from the cache too, and comes back fresh
  replaceRow(list, 'b', list.childNodes[1], null);
  assert.equal(shown(list), '<i>A2</i>');
  updateRows(list, [row('a', 'A2'), row('b')]);
  assert.equal(shown(list), '<i>A2</i><i>b</i>');
});
