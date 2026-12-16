/** Property-based tests for Group C: Markdown pipeline, B5 XSS/spoofing security, footnotes, callouts, math, mermaid, code & user chips (BUG-16..BUG-22). */
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { createDomHarness, fc, PBT_DOM_RUNS, PBT_RUNS } from './dom-harness.mjs';

const { equal: eq, deepEqual: deq, ok } = assert;

const h = await createDomHarness({
  md: 'markdown/index.ts',
  mdExt: 'markdown/extensions.ts',
  mdSanitize: 'markdown/sanitize.ts',
  mdMath: 'markdown/math.ts',
  mdMermaid: 'markdown/mermaid.ts',
  mdCode: 'markdown/code.ts',
  mdHeavyShared: 'markdown/heavy-shared.ts',
  mdUserChips: 'markdown/user-chips.ts',
});

after(async () => {
  h.mod.mdMermaid.disposeMermaid();
  h.mod.mdMath.disposeKatexCss();
  await h.dispose();
});

const parseHtml = (html) => new h.window.DOMParser().parseFromString(html, 'text/html');

const ALLOWED_DATA_ATTRS = new Set([
  'data-dci-wire',
  'data-callout',
  'data-family',
  'data-icon',
  'data-dci-wikilink',
  'data-dci-fn',
  'data-dci-footnotes',
]);

const OBJECT_PROTO_KEYS = Object.getOwnPropertyNames(Object.prototype);

const alnumStr = (minLength = 1, maxLength = 12) =>
  fc.stringMatching(new RegExp(`^[a-zA-Z0-9_-]{${minLength},${maxLength}}$`));

const safeLabelStr = (minLength = 1, maxLength = 10) =>
  fc.stringMatching(new RegExp(`^[a-zA-Z0-9]{${minLength},${maxLength}}$`));

describe('markdown & security PBTs (BUG-16..BUG-22)', () => {
  it('BUG-16: B5 XSS/spoofing defense via real DOMPurify, escaped raw HTML, safe href/img & SVG sanitization', () => {
    const { renderMarkdown } = h.mod.md;
    const { sanitizeMarkdown, sanitizeSvg, isSafeHref, isHttpImageUrl, escapeHtml } = h.mod.mdSanitize;

    const safeHrefArb = fc.oneof(
      fc.tuple(fc.constantFrom('https://', 'HTTPS://', 'http://', 'Http://'), alnumStr(1, 10), alnumStr(1, 8))
        .map(([scheme, host, path]) => ` ${scheme}${host}.example/${path} `),
      fc.tuple(alnumStr(1, 8), alnumStr(1, 8)).map(([u, d]) => `mailto:${u}@${d}.com`),
      alnumStr(1, 10).map((frag) => `#${frag}`),
    );
    const unsafeHrefArb = fc.oneof(
      alnumStr(1, 10).map((s) => `javascript:${s}`),
      alnumStr(1, 10).map((s) => `JaVaScRiPt:${s}`),
      alnumStr(1, 10).map((s) => `data:text/html,${s}`),
      alnumStr(1, 10).map((s) => `vbscript:${s}`),
      alnumStr(1, 10).map((s) => `https:${s}`),
      alnumStr(1, 10).map((s) => `http:${s}`),
      alnumStr(1, 10).map((s) => `ftp://host/${s}`),
      alnumStr(1, 10).map((s) => `/${s}`),
      alnumStr(1, 10),
      fc.constant(''),
    );

    // 1. URI validators & escapeHtml
    fc.assert(
      fc.property(safeHrefArb, unsafeHrefArb, fc.string({ maxLength: 60 }), (safeUrl, unsafeUrl, rawText) => {
        eq(isSafeHref(safeUrl), true);
        eq(isSafeHref(unsafeUrl), false);
        const trimmed = safeUrl.trim().toLowerCase();
        eq(isHttpImageUrl(safeUrl), trimmed.startsWith('http://') || trimmed.startsWith('https://'));
        eq(isHttpImageUrl(unsafeUrl), false);
        const escaped = escapeHtml(rawText);
        const doc = parseHtml(`<div id="e">${escaped}</div>`);
        eq(doc.getElementById('e')?.textContent ?? '', rawText);
      }),
      { numRuns: PBT_RUNS },
    );

    // 2. Real DOMPurify sanitization strips style, unwhitelisted data-*, forbidden tags, on* handlers & unsafe URIs
    const badTagArb = fc.constantFrom('script', 'style', 'iframe', 'object', 'embed', 'svg', 'form');
    const badAttrNameArb = fc.constantFrom('onclick', 'onerror', 'onload', 'onmouseover', 'onfocus');
    const dataAttrSuffixArb = fc.stringMatching(/^[a-z]{2,8}$/).filter((s) => s !== 'callout' && s !== 'family' && s !== 'icon');

    fc.assert(
      fc.property(
        badTagArb,
        badAttrNameArb,
        dataAttrSuffixArb,
        alnumStr(1, 10),
        unsafeHrefArb,
        (badTag, evAttr, dataSuffix, payload, badUri) => {
          const dirtyHtml = [
            `<${badTag} ${evAttr}="alert('${payload}')">${payload}</${badTag}>`,
            `<p style="position:fixed;color:red" data-${dataSuffix}="${payload}" ${evAttr}="alert(1)">${payload}</p>`,
            `<span data-dci-wire="${payload}" data-evil-${dataSuffix}="x">${payload}</span>`,
            `<a href="${badUri}" style="display:block">link</a>`,
            `<img src="${badUri}" ${evAttr}="alert(1)" style="width:1px">`,
          ].join('');

          const clean = sanitizeMarkdown(dirtyHtml);
          const doc = parseHtml(clean);

          eq(doc.querySelectorAll('script, style, iframe, object, embed, svg, form, meta, link').length, 0);
          for (const el of doc.body.querySelectorAll('*')) {
            eq(el.hasAttribute('style'), false);
            for (const attr of [...el.attributes]) {
              ok(!attr.name.startsWith('on'), `unexpected event handler ${attr.name}`);
              if (attr.name.startsWith('data-')) {
                ok(ALLOWED_DATA_ATTRS.has(attr.name), `unexpected data-* attr ${attr.name}`);
              }
            }
          }
          for (const a of doc.querySelectorAll('a[href]')) {
            const href = a.getAttribute('href') ?? '';
            if (href) eq(isSafeHref(href), true);
          }
          for (const img of doc.querySelectorAll('img[src]')) {
            const src = img.getAttribute('src') ?? '';
            if (src) ok(isSafeHref(src) || /^data:/i.test(src), `unexpected img src ${src}`);
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );

    // 3. renderMarkdown escapes raw HTML spoofing (<span data-dci-wire>, <script>, <img onerror>, etc.) & unsafe links/images
    fc.assert(
      fc.property(
        alnumStr(1, 10),
        badTagArb,
        badAttrNameArb,
        unsafeHrefArb.filter((u) => !/[()[\]\n]/.test(u)),
        (label, badTag, evAttr, badUri) => {
          const md = [
            `<span data-dci-wire="${label}">${label}</span>`,
            '',
            `<${badTag} ${evAttr}="alert(1)">${label}</${badTag}>`,
            '',
            `[click](${badUri}) ![pic](${badUri})`,
          ].join('\n');
          const html = renderMarkdown(md);
          const doc = parseHtml(html);

          eq(doc.querySelectorAll('[data-dci-wire]').length, 0);
          eq(doc.querySelectorAll('script, style, iframe, object, embed, svg, form, a, img').length, 0);
          for (const el of doc.body.querySelectorAll('*')) {
            eq(el.hasAttribute('style'), false);
            for (const attr of [...el.attributes]) ok(!attr.name.startsWith('on'));
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );

    // 4. sanitizeSvg removes <script>, <foreignObject>, <image>, <feImage>, data-*, external CSS/urls, on* handlers, and unsafe URIs while preserving SVG geometry
    fc.assert(
      fc.property(alnumStr(1, 10), badAttrNameArb, unsafeHrefArb, (label, evAttr, badUri) => {
        const dirtySvg =
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="100%" ${evAttr}="alert(1)">` +
          `<style>@import url("https://evil.example/a.css"); body { display: none; } #m1 rect { fill: #333; }</style>` +
          `<script>alert("${label}")</script>` +
          `<foreignObject width="100" height="50"><div>${label}</div></foreignObject>` +
          `<image href="https://evil.example/track.png" width="10" height="10"/>` +
          `<filter id="f"><feImage href="https://evil.example/track2.png"/></filter>` +
          `<a href="${badUri}"><text x="0" y="10">${label}</text></a>` +
          `<g data-dci-wire="spoof" data-dci-wikilink="injected" data-evil="1" transform="translate(40, 20)">` +
          `<rect width="80" height="30" style="background-image:url(https://evil.example/leak)" filter="url(https://evil.example/f.svg#x)"/>` +
          `<path d="M0 0 L10 10" marker-end="url(#arrow)"/></g>` +
          `<rect width="10" height="10" ${evAttr}="alert(2)"/>` +
          `</svg>`;
        const cleanSvg = sanitizeSvg(dirtySvg);
        const doc = parseHtml(cleanSvg);

        eq(doc.querySelectorAll('script, foreignObject, foreignobject, image, feImage, feimage').length, 0);
        const svgEl = doc.querySelector('svg');
        eq(svgEl?.getAttribute('viewBox'), '0 0 200 100');
        eq(svgEl?.getAttribute('width'), '100%');
        eq(doc.querySelector('g')?.getAttribute('transform'), 'translate(40, 20)');
        eq(doc.querySelector('path')?.getAttribute('d'), 'M0 0 L10 10');
        eq(doc.querySelector('path')?.getAttribute('marker-end'), 'url(#arrow)');
        const rectEl = doc.querySelector('g rect');
        eq(rectEl?.getAttribute('height'), '30');
        eq(rectEl?.getAttribute('style'), null);
        eq(rectEl?.getAttribute('filter'), null);
        const styleText = doc.querySelector('style')?.textContent ?? '';
        ok(!styleText.includes('@import') && !styleText.includes('body'), 'global CSS or @import leaked');
        ok(styleText.includes('#m1 rect'), 'scoped #id CSS rule stripped');
        for (const el of doc.body.querySelectorAll('*')) {
          for (const attr of [...el.attributes]) {
            ok(!attr.name.startsWith('on'), `SVG leaked event attr ${attr.name}`);
            ok(!attr.name.startsWith('data-'), `SVG leaked wildcard data-* attr ${attr.name}`);
            if ((attr.name === 'href' || attr.name === 'xlink:href' || attr.name === 'src') && attr.value) {
              eq(isSafeHref(attr.value), true);
            }
          }
        }
      }),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('BUG-17: footnotes normalize CRLF, mask fences/multi-backticks/comments, number in order & isolate render IDs', () => {
    const { extractFootnotes } = h.mod.mdExt;
    const { renderMarkdown } = h.mod.md;

    const eolArb = fc.constantFrom('\r\n', '\r', '\n');
    const idPoolArb = fc.uniqueArray(safeLabelStr(2, 6), { minLength: 4, maxLength: 8 });

    fc.assert(
      fc.property(
        idPoolArb,
        eolArb,
        fc.constantFrom('```', '~~~'),
        fc.integer({ min: 2, max: 4 }),
        fc.shuffledSubarray([0, 1, 2], { minLength: 1, maxLength: 3 }),
        (ids, eol, fenceTok, inlineTicks, refOrderIdx) => {
          const refIds = refOrderIdx.map((i) => ids[i]);
          const maskedFenceId = ids[3];
          const maskedTickId = ids[4] ?? `${ids[0]}_t`;
          const maskedCommentId = ids[5] ?? `${ids[0]}_c`;
          const unusedId = ids[6] ?? `${ids[0]}_u`;

          const ticks = '`'.repeat(inlineTicks);
          const bodyParts = [
            `Intro ${ticks}inline [^${maskedTickId}]${ticks} and %%comment [^${maskedCommentId}]%%.`,
            // Inline backtick on ``` fence-like prefix MUST NOT open a fence
            '```js`inline`',
            ...refIds.map((id, idx) => `Para ${idx} cites [^${id}] again [^${id}].`),
            `${fenceTok}md`,
            `Inside fence [^${maskedFenceId}]`,
            `[^${maskedFenceId}]: masked def in fence`,
            `${fenceTok}`,
          ];

          const defIds = [...new Set([...refIds, maskedFenceId, maskedTickId, maskedCommentId, unusedId])];
          const defsBlock = defIds.map((id, i) => `[^${id}]: Body for ${id}${eol}  cont ${i}`);
          const docStr = [...bodyParts, '', ...defsBlock, ''].join(eol);

          const extracted = extractFootnotes(docStr);
          eq(extracted.text.includes('\r'), false);
          for (const d of extracted.definitions) eq(d.body.includes('\r'), false);

          // Exact deduplicated first-appearance order 1..k
          deq(
            extracted.definitions.map((d) => [d.id, d.number]),
            refIds.map((id, idx) => [id, idx + 1]),
          );

          // Render twice and verify visible numbers + disjoint IDs across renders
          const html1 = renderMarkdown(docStr);
          const html2 = renderMarkdown(docStr);
          const dom1 = parseHtml(html1);
          const dom2 = parseHtml(html2);

          deq(
            [...dom1.querySelectorAll('.dci-md-fnnum')].map((el) => el.textContent),
            refIds.map((_, idx) => `${idx + 1}.`),
          );

          const ids1 = new Set([...dom1.querySelectorAll('[id]')].map((el) => el.id));
          const ids2 = new Set([...dom2.querySelectorAll('[id]')].map((el) => el.id));
          ok(ids1.size >= refIds.length * 2);
          for (const id of ids1) {
            ok(id.startsWith('dci-md-'));
            eq(ids2.has(id), false, `render ID ${id} collided across consecutive renders`);
          }
          for (const a of dom1.querySelectorAll('a[data-dci-fn]')) {
            const targetId = (a.getAttribute('href') ?? '').slice(1);
            ok(ids1.has(targetId), `dangling footnote href #${targetId}`);
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );

    // Also verify CRLF without any footnotes still strips all \r
    fc.assert(
      fc.property(fc.array(alnumStr(1, 10), { minLength: 1, maxLength: 6 }), eolArb, (lines, eol) => {
        const res = extractFootnotes(lines.join(eol));
        eq(res.text.includes('\r'), false);
        eq(res.definitions.length, 0);
      }),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-18: callout prototype safety, inline title, image alt/width!=0, link rel & comment block bounds', () => {
    const { renderMarkdown } = h.mod.md;

    const protoAndCustomKinds = fc.oneof(
      fc.constantFrom(...OBJECT_PROTO_KEYS.filter((k) => /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(k))),
      fc.constantFrom('note', 'tip', 'warning', 'danger', 'question', 'quote'),
      fc.stringMatching(/^[a-zA-Z][a-zA-Z0-9_-]{0,10}$/),
    );

    const KNOWN_CALLOUT_META = new Map([
      ['note', { label: 'Note', family: 'blue', icon: 'pencil' }],
      ['tip', { label: 'Tip', family: 'green', icon: 'bulb' }],
      ['warning', { label: 'Warning', family: 'amber', icon: 'alert-triangle' }],
      ['danger', { label: 'Danger', family: 'red', icon: 'x-octagon' }],
      ['question', { label: 'Question', family: 'purple', icon: 'help-circle' }],
      ['quote', { label: 'Quote', family: 'gray', icon: 'quote' }],
    ]);

    // 1. Callout prototype safety, inline/default title, family/icon attrs & fold chevron
    fc.assert(
      fc.property(
        protoAndCustomKinds,
        fc.constantFrom('', '+', '-'),
        fc.boolean(),
        safeLabelStr(2, 8),
        safeLabelStr(2, 8),
        safeLabelStr(2, 10),
        (kind, fold, hasTitle, boldWord, codeWord, bodyWord) => {
          const titlePart = hasTitle ? ` **${boldWord}** \`${codeWord}\`` : '';
          const md = `> [!${kind}]${fold}${titlePart}\n> ${bodyWord}`;
          const doc = parseHtml(renderMarkdown(md));
          const box = doc.querySelector('.dci-md-callout');
          ok(box !== null, `missing callout for kind=${kind}`);
          const lower = kind.toLowerCase();
          eq(box.getAttribute('data-callout'), lower);

          const known = KNOWN_CALLOUT_META.get(lower);
          const expectedFamily = known ? known.family : 'blue';
          const expectedIcon = known ? known.icon : 'info';
          const expectedDefaultLabel = known ? known.label : lower[0].toUpperCase() + lower.slice(1);

          const family = box.getAttribute('data-family');
          const icon = box.querySelector('.dci-md-callout-icon')?.getAttribute('data-icon');
          ok(family && family !== 'undefined');
          ok(icon && icon !== 'undefined');
          if (known || OBJECT_PROTO_KEYS.includes(kind)) {
            eq(family, expectedFamily);
            eq(icon, expectedIcon);
          }

          const label = box.querySelector('.dci-md-callout-label');
          ok(label !== null);
          if (hasTitle) {
            eq(label.querySelector('strong')?.textContent, boldWord);
            eq(label.querySelector('code')?.textContent, codeWord);
          } else if (known || OBJECT_PROTO_KEYS.includes(kind)) {
            eq(label.textContent, expectedDefaultLabel);
          } else {
            ok((label.textContent ?? '').length > 0 && label.textContent !== 'undefined');
          }

          const chev = box.querySelector('.dci-md-callout-chevron');
          if (fold === '+' || fold === '-') {
            eq(box.tagName, 'DETAILS');
            ok(chev !== null);
            eq(box.hasAttribute('open'), fold === '+');
          } else {
            eq(box.tagName, 'DIV');
            eq(chev, null);
          }
          ok((box.querySelector('.dci-md-callout-body')?.textContent ?? '').includes(bodyWord));
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );

    // 2. Image alt preserves * _ ~ and width=0 omits width attr
    const altCoreArb = fc.tuple(safeLabelStr(2, 6), fc.constantFrom('*', '_', '~'), safeLabelStr(1, 5), fc.constantFrom('*', '_', '~'))
      .map(([a, s1, b, s2]) => `${a}${s1}${b}${s2}end`);

    fc.assert(
      fc.property(
        altCoreArb,
        fc.oneof(fc.constant(0), fc.integer({ min: 1, max: 999 })),
        safeLabelStr(2, 8),
        (altText, width, path) => {
          const md = `![${altText}|${width}](https://example.com/${path}.png)`;
          const doc = parseHtml(renderMarkdown(md));
          const img = doc.querySelector('img');
          ok(img !== null);
          if (width === 0) {
            eq(img.hasAttribute('width'), false);
            eq(img.getAttribute('alt'), `${altText}|0`);
          } else {
            eq(img.getAttribute('width'), String(width));
            eq(img.getAttribute('alt'), altText);
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );

    // 3. Link target/rel invariants + dciCommentBlock bounds
    fc.assert(
      fc.property(
        safeLabelStr(2, 8),
        safeLabelStr(2, 8),
        safeLabelStr(3, 10),
        safeLabelStr(3, 10),
        (linkLabel, frag, secret, afterPara) => {
          const md = [
            `[m](mailto:${linkLabel}@example.com) [h](#${frag}) [e](https://example.com/${frag})`,
            '',
            '%%',
            `SECRET_${secret}`,
            '%%   ',
            `AFTER_${afterPara}`,
          ].join('\n');
          const doc = parseHtml(renderMarkdown(md));
          const links = [...doc.querySelectorAll('a')];
          eq(links.length, 3);
          for (const localLink of links.slice(0, 2)) {
            eq(localLink.hasAttribute('rel'), false);
            eq(localLink.hasAttribute('target'), false);
          }
          eq(links[2].getAttribute('target'), '_blank');
          eq(links[2].getAttribute('rel'), 'noopener noreferrer');

          const bodyText = doc.body.textContent ?? '';
          eq(bodyText.includes(`SECRET_${secret}`), false);
          ok(bodyText.includes(`AFTER_${afterPara}`));
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
  });

  it('BUG-19: math extensions handle single/multi-line $$, $a\\\\$, skip currency & activateMath is idempotent', () => {
    const { mathMarkedExtensions, activateMath, ensureKatexCss, disposeKatexCss } = h.mod.mdMath;
    const { renderMarkdown, registerMarkdownExtension } = h.mod.md;
    const { decodeBase64Utf8, encodeBase64Utf8 } = h.mod.mdHeavyShared;

    const off = registerMarkdownExtension({
      name: 'pbt-math',
      marked: { extensions: mathMarkedExtensions },
      allowAttrs: ['data-dci-md-math', 'data-dci-md-display'],
    });

    const validTexArb = fc.tuple(
      fc.constantFrom('x', 'y', 'alpha', 'beta'),
      fc.integer({ min: 1, max: 9 }),
      fc.constantFrom('', '\\\\'),
    ).map(([v, n, trail]) => `\\frac{${v}}{${n}} + ${v}^2${trail}`);

    try {
      // 1. Single-line $$, multi-line $$, $a\\$ inline math, currency skip
      fc.assert(
        fc.property(
          validTexArb,
          validTexArb,
          fc.integer({ min: 1, max: 999 }),
          fc.integer({ min: 1, max: 999 }),
          (texA, texB, usd1, usd2) => {
            const singlePair = renderMarkdown(`$$${texA}$$\n\n$$${texB}$$`);
            const singleNodes = [...parseHtml(singlePair).querySelectorAll('[data-dci-md-math]')];
            eq(singleNodes.length, 2);
            deq(
              singleNodes.map((n) => [n.getAttribute('data-dci-md-display'), decodeBase64Utf8(n.getAttribute('data-dci-md-math') ?? '')]),
              [['1', texA], ['1', texB]],
            );

            // Single-line same-paragraph $$a$$ + $$b$$ does not throw and emits math placeholder(s)
            const sameLineNodes = [...parseHtml(renderMarkdown(`$$${texA}$$ + $$${texB}$$`)).querySelectorAll('[data-dci-md-math]')];
            ok(sameLineNodes.length >= 1);

            const multi = renderMarkdown(`$$\n${texA} +\n${texB}\n$$`);
            const multiNodes = [...parseHtml(multi).querySelectorAll('[data-dci-md-math]')];
            eq(multiNodes.length, 1);
            eq(multiNodes[0].getAttribute('data-dci-md-display'), '1');
            eq(decodeBase64Utf8(multiNodes[0].getAttribute('data-dci-md-math') ?? ''), `${texA} +\n${texB}`);

            const inline = renderMarkdown(`Look $${texA}$ end`);
            const inlineNodes = [...parseHtml(inline).querySelectorAll('[data-dci-md-math]')];
            eq(inlineNodes.length, 1);
            eq(inlineNodes[0].getAttribute('data-dci-md-display'), '0');
            eq(decodeBase64Utf8(inlineNodes[0].getAttribute('data-dci-md-math') ?? ''), texA);

            const currency = renderMarkdown(`Total is $${usd1} and $${usd2}.00 today.`);
            eq(parseHtml(currency).querySelectorAll('[data-dci-md-math]').length, 0);
          },
        ),
        { numRuns: PBT_DOM_RUNS },
      );

      // 2. Real KaTeX activateMath rendering, idempotency, error fallback & CSS injection/cleanup
      fc.assert(
        fc.property(validTexArb, safeLabelStr(4, 10), (validTex, badCmd) => {
          const invalidTex = `\\noSuchCmd_${badCmd}{1`;
          const root = h.document.createElement('div');
          root.innerHTML =
            renderMarkdown(`Inline $${validTex}$`) +
            `<span class="dci-md-math-inline" data-dci-md-math="${encodeBase64Utf8(invalidTex)}" data-dci-md-display="0"></span>`;
          h.document.body.appendChild(root);
          try {
            activateMath(root);
            const [okNode, errNode] = [...root.querySelectorAll('[data-dci-md-math]')];
            ok(okNode.classList.contains('dci-md-math-rendered'));
            ok(okNode.querySelector('.katex') !== null);
            ok(errNode.classList.contains('dci-md-math-error'));
            eq(errNode.classList.contains('dci-md-math-rendered'), false);
            eq(errNode.textContent, invalidTex);
            ok((errNode.getAttribute('title') ?? '').length > 0);
            ok(h.document.getElementById('dci-md-katex-css') !== null);

            const snapshot = root.innerHTML;
            ensureKatexCss();
            activateMath(root);
            eq(root.innerHTML, snapshot);
            eq(h.document.querySelectorAll('#dci-md-katex-css').length, 1);
          } finally {
            root.remove();
            disposeKatexCss();
            eq(h.document.getElementById('dci-md-katex-css'), null);
          }
        }),
        { numRuns: PBT_DOM_RUNS },
      );
    } finally {
      off();
    }
  });

  it('BUG-20: mermaid parseCssColor (% and 3/4/6/8-hex), detectHostTheme fallback chain & disposeMermaid', async () => {
    const { parseCssColor, detectHostTheme, renderMermaidBlock, activateMermaid, disposeMermaid } = h.mod.mdMermaid;

    // 1. parseCssColor for 3/4/6/8 hex and integer/% rgb/rgba + invalid inputs
    const nibble = fc.integer({ min: 0, max: 15 });
    const byte = fc.integer({ min: 0, max: 255 });
    const pct = fc.integer({ min: 0, max: 100 });
    const hexCase = (s, upper) => (upper ? s.toUpperCase() : s.toLowerCase());

    fc.assert(
      fc.property(
        nibble, nibble, nibble, nibble,
        byte, byte, byte, byte,
        pct, pct, pct,
        fc.boolean(),
        (n1, n2, n3, n4, b1, b2, b3, b4, p1, p2, p3, upper) => {
          const h3 = `#${n1.toString(16)}${n2.toString(16)}${n3.toString(16)}`;
          const h4 = `${h3}${n4.toString(16)}`;
          deq(parseCssColor(` ${hexCase(h3, upper)} `), { r: n1 * 17, g: n2 * 17, b: n3 * 17 });
          deq(parseCssColor(hexCase(h4, upper)), { r: n1 * 17, g: n2 * 17, b: n3 * 17 });

          const hx = (v) => v.toString(16).padStart(2, '0');
          const h6 = `#${hx(b1)}${hx(b2)}${hx(b3)}`;
          const h8 = `${h6}${hx(b4)}`;
          deq(parseCssColor(hexCase(h6, upper)), { r: b1, g: b2, b: b3 });
          deq(parseCssColor(hexCase(h8, upper)), { r: b1, g: b2, b: b3 });

          deq(parseCssColor(`rgb(${b1}, ${b2}, ${b3})`), { r: b1, g: b2, b: b3 });
          deq(parseCssColor(`rgba(${b1} ${b2} ${b3} / 0.5)`), { r: b1, g: b2, b: b3 });

          const parsedPct = parseCssColor(`rgba(${p1}%, ${p2}%, ${p3}%, 0.4)`);
          ok(parsedPct !== null);
          ok(Math.abs(parsedPct.r - (p1 / 100) * 255) < 1e-9);
          ok(Math.abs(parsedPct.g - (p2 / 100) * 255) < 1e-9);
          ok(Math.abs(parsedPct.b - (p3 / 100) * 255) < 1e-9);
        },
      ),
      { numRuns: PBT_RUNS },
    );

    const badColorArb = fc.oneof(
      fc.constantFrom('', 'red', '#12', '#12345', '#1234567', '#zzzzzz', 'rgb(1, 2)', 'rgb(a, b, c)', 'hsl(0, 100%, 50%)'),
      safeLabelStr(2, 8).map((s) => `notcolor_${s}`),
    );
    fc.assert(
      fc.property(badColorArb, (bad) => {
        eq(parseCssColor(bad), null);
      }),
      { numRuns: PBT_RUNS },
    );

    // 2. detectHostTheme precedence: attr > class > CSS luminance > matchMedia
    const prevCs = h.window.getComputedStyle;
    const docEl = h.document.documentElement;
    const lin = (v) => {
      const s = v / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };

    fc.assert(
      fc.property(
        fc.constantFrom(null, 'dark', 'light', 'custom-dark-theme', 'other'),
        fc.constantFrom('data-theme', 'data-dsw-theme', 'data-color-scheme'),
        fc.constantFrom(null, 'dark', 'theme-dark'),
        fc.option(fc.tuple(byte, byte, byte), { nil: null }),
        fc.boolean(),
        (attrVal, attrName, cls, cssRgb, mediaDark) => {
          try {
            if (attrVal !== null) docEl.setAttribute(attrName, attrVal);
            if (cls !== null) docEl.classList.add(cls);
            const cssStr = cssRgb ? `rgb(${cssRgb[0]}, ${cssRgb[1]}, ${cssRgb[2]})` : '';
            h.window.getComputedStyle = () => ({ getPropertyValue: () => cssStr });
            h.setMatchMedia(mediaDark);

            let expected;
            if (attrVal && /dark/i.test(attrVal)) expected = 'dark';
            else if (attrVal && /light/i.test(attrVal)) expected = 'default';
            else if (cls) expected = 'dark';
            else if (cssRgb) {
              const lum = 0.2126 * lin(cssRgb[0]) + 0.7152 * lin(cssRgb[1]) + 0.0722 * lin(cssRgb[2]);
              expected = lum > 0.55 ? 'dark' : 'default';
            } else {
              expected = mediaDark ? 'dark' : 'default';
            }

            eq(detectHostTheme(), expected);
          } finally {
            docEl.removeAttribute('data-theme');
            docEl.removeAttribute('data-dsw-theme');
            docEl.removeAttribute('data-color-scheme');
            docEl.classList.remove('dark', 'theme-dark');
            h.window.getComputedStyle = prevCs;
            h.setMatchMedia(false);
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );

    // 3. activateMermaid -> IntersectionObserver render -> theme change marks stale -> disposeMermaid cleans up
    await fc.assert(
      fc.asyncProperty(safeLabelStr(2, 8), async (nodeLabel) => {
        const root = h.document.createElement('div');
        root.innerHTML = renderMermaidBlock(`graph TD;\n${nodeLabel}-->Done;`);
        h.document.body.appendChild(root);
        let off;
        try {
          docEl.removeAttribute('data-theme');
          off = activateMermaid(root);
          const el = root.querySelector('[data-dci-md-mermaid]');
          ok(el !== null);
          h.triggerIntersection([{ target: el, isIntersecting: true }]);
          await new Promise((r) => setTimeout(r, 20));
          eq(el.getAttribute('data-dci-md-state'), 'rendered');
          eq(el.getAttribute('data-dci-md-theme'), 'default');

          docEl.setAttribute('data-theme', 'dark');
          await new Promise((r) => setTimeout(r, 40));
          eq(el.getAttribute('data-dci-md-state'), 'pending');
        } finally {
          off?.();
          disposeMermaid();
          disposeMermaid();
          docEl.removeAttribute('data-theme');
          root.remove();
        }
      }),
      { numRuns: 8 },
    );
  });

  it('BUG-21: code highlight prototype/alias guards, unknown lang class omission & UTF-8 base64 roundtrip', () => {
    const { resolveHighlightLanguage, renderCodeBlock } = h.mod.mdCode;
    const { encodeBase64Utf8, decodeBase64Utf8, safeLanguageClass } = h.mod.mdHeavyShared;

    // 1. Prototype keys & dead objective-c return '' and omit <code> class
    fc.assert(
      fc.property(
        fc.constantFrom(...OBJECT_PROTO_KEYS, 'objective-c', 'unknown_lang_xyz'),
        fc.string({ maxLength: 40 }),
        (lang, codeText) => {
          eq(resolveHighlightLanguage(lang), '');
          eq(resolveHighlightLanguage(`  ${lang.toUpperCase()}  `), '');
          const html = renderCodeBlock({ type: 'code', raw: '', text: codeText, lang });
          eq(html.includes('class=""'), false);
          eq(html.includes('class="hljs '), false);
          const doc = parseHtml(html);
          const codeEl = doc.querySelector('pre.dci-md-pre > code');
          ok(codeEl !== null);
          eq(codeEl.hasAttribute('class'), false);
          eq(codeEl.textContent, codeText);
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // 2. Known languages & aliases resolve consistently and emit valid class
    const knownAliases = [
      ['html', 'xml'], ['htm', 'xml'], ['svg', 'xml'], ['vue', 'xml'], ['md', 'markdown'], ['yml', 'yaml'],
      ['sh', 'bash'], ['zsh', 'bash'], ['ps1', 'powershell'], ['pwsh', 'powershell'], ['docker', 'dockerfile'],
      ['make', 'makefile'], ['c++', 'cpp'], ['c#', 'csharp'], ['cs', 'csharp'], ['rs', 'rust'], ['py', 'python'],
      ['rb', 'ruby'], ['kt', 'kotlin'], ['jsx', 'javascript'], ['mjs', 'javascript'], ['cjs', 'javascript'],
      ['tsx', 'typescript'], ['mts', 'typescript'], ['cts', 'typescript'], ['jsonc', 'json'],
      ['text', 'plaintext'], ['txt', 'plaintext'], ['plain', 'plaintext'], ['ts', 'ts'], ['typescript', 'typescript'],
    ];
    eq(resolveHighlightLanguage('vue'), 'xml');
    fc.assert(
      fc.property(fc.constantFrom(...knownAliases), fc.boolean(), safeLabelStr(2, 10), ([rawLang, target], upper, ident) => {
        const input = upper ? ` ${rawLang.toUpperCase()} ` : rawLang;
        const resolved = resolveHighlightLanguage(input);
        ok(resolved === rawLang || resolved === target, `unexpected language resolution ${rawLang} -> ${resolved}`);
        const html = renderCodeBlock({ type: 'code', raw: '', text: `const ${ident} = 1;`, lang: input });
        const codeEl = parseHtml(html).querySelector('pre.dci-md-pre > code');
        ok(codeEl !== null);
        eq(codeEl.className, `hljs language-${safeLanguageClass(resolved)}`);
      }),
      { numRuns: PBT_RUNS },
    );

    // 3. UTF-8 base64 roundtrip (including unicode & >32 KiB strings) + corrupt base64 + safeLanguageClass
    fc.assert(
      fc.property(
        fc.string({ unit: 'grapheme', maxLength: 120 }),
        fc.integer({ min: 0, max: 36_000 }),
        (sample, repeatLen) => {
          const wellFormed = sample.toWellFormed();
          const full = repeatLen > 32_000 ? `${wellFormed}${'a'.repeat(repeatLen)}` : wellFormed;
          eq(decodeBase64Utf8(encodeBase64Utf8(full)), full);
        },
      ),
      { numRuns: PBT_RUNS },
    );

    fc.assert(
      fc.property(
        fc.string({ maxLength: 30 }).map((s) => `!!!${s}???`),
        fc.string({ maxLength: 60 }),
        (corruptB64, rawClass) => {
          eq(decodeBase64Utf8(corruptB64), '');
          eq(decodeBase64Utf8(''), '');
          const safe = safeLanguageClass(rawClass);
          if (/^[a-z0-9_+#.-]{1,40}$/i.test(rawClass)) {
            eq(safe, rawClass.toLowerCase());
          } else {
            eq(safe, '');
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );
  });

  it('BUG-22: user-chips word boundaries, skip selectors, unwrap/re-decorate & chipClickGuard', () => {
    const { sessionLabelRanges, decorateUserMarkdownRoot, handleUserChipClick, chipClickGuard } = h.mod.mdUserChips;
    const prevNodeFilterDesc = Object.getOwnPropertyDescriptor(globalThis, 'NodeFilter');
    Object.defineProperty(globalThis, 'NodeFilter', { value: h.window.NodeFilter, configurable: true, writable: true });

    try {

    const validLeft = ['', ' ', '(', '[', '{', '"', "'", '（', '【', '「'];
    const invalidLeft = ['a', '0', '_', 'email', '/'];
    const validRight = ['', ' ', '.', ',', ';', ':', '!', '?', ')', ']', '}', '）', '】', '」'];
    const invalidRight = ['ner', 'a', '0', '_'];

    // 1. sessionLabelRanges strict boundaries & empty label skip
    fc.assert(
      fc.property(
        safeLabelStr(2, 8),
        fc.constantFrom(...validLeft, ...invalidLeft),
        fc.constantFrom(...validRight, ...invalidRight),
        (label, left, right) => {
          const text = `${left}@${label}${right}`;
          const ranges = sessionLabelRanges(text, ['', label, label]);
          const okLeft = validLeft.includes(left);
          const okRight = validRight.includes(right);
          if (okLeft && okRight) {
            eq(ranges.length, 1);
            deq(ranges[0], {
              start: left.length,
              end: left.length + 1 + label.length,
              kind: 'session',
              label: `@${label}`,
              display: label,
              clickable: false,
            });
          } else {
            eq(ranges.length, 0);
          }
        },
      ),
      { numRuns: PBT_RUNS },
    );

    // 2. decorateUserMarkdownRoot skips protected subtrees & cleanly unwraps/re-decorates on actionsRef update
    fc.assert(
      fc.property(
        safeLabelStr(3, 8),
        safeLabelStr(3, 8),
        safeLabelStr(3, 8),
        safeLabelStr(3, 8),
        (lbl1, lbl2, skill1, skill2) => {
          const l1 = `L1_${lbl1}`;
          const l2 = `L2_${lbl2}`;
          const s1 = `sk1_${skill1}`;
          const s2 = `sk2_${skill2}`;

          const root = h.document.createElement('div');
          root.innerHTML = [
            `<p>Hello @${l1} and @${l2} run /${s1} /${s2} @src/app.ts</p>`,
            `<pre>@${l1} /${s1}</pre>`,
            `<code>@${l1} /${s1}</code>`,
            `<a href="https://example.com">@${l1} /${s1}</a>`,
            `<svg><text>@${l1}</text></svg>`,
            `<span class="katex">@${l1}</span>`,
            `<div class="dci-md-mermaid">@${l1}</div>`,
            `<div class="dci-md-codebar">@${l1}</div>`,
            `<span data-dci-wire="WireSession">WireSession</span>`,
          ].join('');
          h.document.body.appendChild(root);

          try {
            const actionsRef = { current: { referenceLabels: [l1], skillNames: [s1] } };
            decorateUserMarkdownRoot(root, actionsRef);

            // Protected subtrees never contain chips
            for (const sel of ['pre', 'code', 'a', 'svg', '.katex', '.dci-md-mermaid', '.dci-md-codebar']) {
              eq(root.querySelectorAll(`${sel} .dci-umsg-chip`).length, 0);
            }
            const p = root.querySelector('p');
            ok(p !== null);
            ok(p.querySelector(`.dci-umsg-chip[data-chip="session"][title="@${l1}"]`) !== null);
            ok(p.querySelector(`.dci-umsg-chip[data-chip="slash"][title="/${s1}"]`) !== null);
            eq(p.querySelector(`.dci-umsg-chip[data-chip="slash"][title="/${s2}"]`), null);
            // Wire chip converted to non-text session chip
            ok(root.querySelector('.dci-umsg-chip[data-chip="session"][title="WireSession"]:not([data-dci-text-chip])') !== null);

            // Update actionsRef and re-decorate: old text chips unwrap, new matches wrap, no nested chips
            actionsRef.current = { referenceLabels: [l2], skillNames: [s2] };
            decorateUserMarkdownRoot(root, actionsRef);

            eq(root.querySelectorAll('.dci-umsg-chip .dci-umsg-chip').length, 0);
            eq(p.querySelector(`.dci-umsg-chip[data-chip="session"][title="@${l1}"]`), null);
            ok(p.querySelector(`.dci-umsg-chip[data-chip="session"][title="@${l2}"]`) !== null);
            eq(p.querySelector(`.dci-umsg-chip[data-chip="slash"][title="/${s1}"]`), null);
            ok(p.querySelector(`.dci-umsg-chip[data-chip="slash"][title="/${s2}"]`) !== null);
          } finally {
            root.remove();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );

    // 3. chipClickGuard & handleUserChipClick
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 3 }),
        fc.boolean(),
        fc.constantFrom('slash', 'file', 'session', 'folder'),
        safeLabelStr(2, 8),
        (detail, hasNonCollapsedSel, kind, name) => {
          const root = h.document.createElement('div');
          const chip = h.document.createElement(kind === 'session' ? 'span' : 'button');
          chip.className = 'dci-umsg-chip';
          chip.dataset.chip = kind;
          chip.dataset.dciTextChip = kind === 'slash' ? `/${name}` : kind === 'file' ? `@${name}.ts` : `@${name}`;
          const textNode = h.document.createTextNode('label');
          chip.appendChild(textNode);
          root.appendChild(chip);
          h.document.body.appendChild(root);

          const sel = h.window.getSelection();
          try {
            sel?.removeAllRanges();
            if (hasNonCollapsedSel && sel) {
              const range = h.document.createRange();
              range.setStart(textNode, 0);
              range.setEnd(textNode, 3);
              sel.addRange(range);
            }

            const shouldGuard = detail > 1 || (detail !== 0 && hasNonCollapsedSel);
            eq(chipClickGuard({ detail, currentTarget: root }), shouldGuard);

            const files = [];
            const skills = [];
            let prevented = 0;
            const handled = handleUserChipClick(
              { target: chip, currentTarget: root, detail, preventDefault() { prevented += 1; } },
              {
                openFile: (p) => files.push(p),
                openSkill: (s) => skills.push(s),
                skillNames: [name],
                referenceLabels: [name],
              },
            );

            if (shouldGuard || kind === 'session' || kind === 'folder') {
              eq(handled, false);
              eq(prevented, 0);
              eq(files.length, 0);
              eq(skills.length, 0);
            } else if (kind === 'slash') {
              eq(handled, true);
              eq(prevented, 1);
              deq(skills, [name]);
            } else {
              eq(handled, true);
              eq(prevented, 1);
              deq(files, [`${name}.ts`]);
            }
          } finally {
            sel?.removeAllRanges();
            root.remove();
          }
        },
      ),
      { numRuns: PBT_DOM_RUNS },
    );
    } finally {
      if (prevNodeFilterDesc) Object.defineProperty(globalThis, 'NodeFilter', prevNodeFilterDesc);
      else delete globalThis.NodeFilter;
    }
  });
});
