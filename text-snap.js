// ==UserScript==
// @name         Text-Based Snap!
// @namespace    https://github.com/bradynoscarmclean/Text-Based-Snap-
// @version      1.0.0
// @description  Type Snap! blocks as text instead of dragging them.
// @match        https://snap.berkeley.edu/snap/*
// @match        https://snap.berkeley.edu/versions/*
// @match        https://extensions.snap.berkeley.edu/snap/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

/* global world, IDE_Morph, SpriteMorph, BlockMorph, CommandBlockMorph,
   HatBlockMorph, ReporterBlockMorph, RingMorph, StringMorph, SymbolMorph, ArgMorph,
   MultiArgMorph, CommandSlotMorph, InputSlotMorph, BooleanSlotMorph,
   SyntaxElementMorph, ColorSlotMorph, Color, Point, DialogBoxMorph, MenuMorph */

(function () {
    'use strict';

    if (window.TextSnap) {
        window.TextSnap.toggle();
        return;
    }

    // ---------------------------------------------------------------------
    // Words you can type for the little pictures (symbols) on some blocks

    var SYMBOL_WORDS = {
        flag: [['green', 'flag'], ['flag'], ['⚑']],
        turnRight: [['right'], ['clockwise'], ['cw'], ['↻']],
        turnLeft: [['left'], ['counterclockwise'], ['ccw'], ['↺']],
        clockwise: [['right'], ['clockwise'], ['cw'], ['↻']],
        counterclockwise: [['left'], ['counterclockwise'], ['ccw'], ['↺']],
        pause: [['pause']],
        arrowRight: [['->'], ['→']],
        blitz: [['⚡'], ['lightning']]
    };

    // Unit words you don't have to type (wait 1 = wait 1 secs), and that
    // are left out when blocks are turned into text
    var UNIT_WORDS = {secs: true, steps: true, degrees: true, '%': true,
        beats: true, bpm: true};

    var INFIX_WORDS = {
        '×': ['×', '*'],
        '≤': ['≤', '<='],
        '≥': ['≥', '>='],
        '≠': ['≠', '!=']
    };

    function norm(word) {
        return word.toLowerCase().replace(/[:?]/g, '');
    }

    function isNumber(text) {
        return text.trim() !== '' && !isNaN(Number(text));
    }

    function TextSnapError(message, lineNo) {
        this.message = lineNo ? 'Line ' + lineNo + ': ' + message : message;
    }

    // ---------------------------------------------------------------------
    // Tokenizer
    //   word         -> {t: 'word', v}
    //   (...) <...>  -> {t: 'group', v}  (a reporter, a variable or a value)
    //   [...] "..."  -> {t: 'str', v}    (always plain text)

    function opensAngle(s, i) {
        return s[i] === '<' && i + 1 < s.length && !/[\s=]/.test(s[i + 1]);
    }

    function tokenize(s, lineNo) {
        var toks = [], i = 0, start, stack, c, word;
        while (i < s.length) {
            c = s[i];
            if (/\s/.test(c)) {
                i += 1;
            } else if (c === '"') {
                start = i + 1;
                i = s.indexOf('"', start);
                if (i < 0) {
                    throw new TextSnapError('missing closing "', lineNo);
                }
                toks.push({t: 'str', v: s.slice(start, i)});
                i += 1;
            } else if (c === '(' || c === '[' || opensAngle(s, i)) {
                start = i;
                stack = [];
                while (i < s.length) {
                    c = s[i];
                    if (stack[stack.length - 1] === ']') {
                        if (c === ']') {stack.pop(); }
                    } else if (c === '"') {
                        i = s.indexOf('"', i + 1);
                        if (i < 0) {break; }
                    } else if (c === '(') {
                        stack.push(')');
                    } else if (c === '[') {
                        stack.push(']');
                    } else if (opensAngle(s, i)) {
                        stack.push('>');
                    } else if (c === ')' && stack[stack.length - 1] === ')') {
                        stack.pop();
                    } else if (c === '>' && stack[stack.length - 1] === '>' &&
                            !/\s/.test(s[i - 1])) {
                        stack.pop();
                    }
                    i += 1;
                    if (!stack.length) {break; }
                }
                if (stack.length || i < 0) {
                    throw new TextSnapError(
                        'a bracket is missing its partner in "' +
                            s.slice(start) + '"',
                        lineNo
                    );
                }
                toks.push({
                    t: s[start] === '[' ? 'str' : 'group',
                    v: s.slice(start + 1, i - 1)
                });
            } else {
                start = i;
                while (i < s.length && !/[\s(["]/.test(s[i]) &&
                        !opensAngle(s, i)) {
                    i += 1;
                }
                word = s.slice(start, i);
                if (/^-?[\d.]+%$/.test(word)) { // "500%" -> "500" "%"
                    toks.push({t: 'word', v: word.slice(0, -1)});
                    toks.push({t: 'word', v: '%'});
                } else if (norm(word) !== '' || isNumber(word)) {
                    toks.push({t: 'word', v: word});
                }
            }
        }
        return toks;
    }

    // ---------------------------------------------------------------------
    // Block templates: each block is turned into a list of items
    // (label words, symbols, slots) by looking at a fresh copy of it.

    function describeBlock(block) {
        var items = [], inputIdx = -1;
        block.parts().forEach(function (part) {
            if (part instanceof SyntaxElementMorph) {
                inputIdx += 1;
            }
            if (part instanceof MultiArgMorph) {
                if (part.slotSpec instanceof Array || part.groupInputs > 1) {
                    items.push({kind: 'skip'}); // e.g. "else if" expansion
                } else if (part.infix) {
                    items.push({
                        kind: 'infix',
                        input: inputIdx,
                        seps: (INFIX_WORDS[part.infix] || [part.infix]).map(
                            function (w) {return w.split(' ').map(norm); }
                        )
                    });
                } else {
                    items.push({kind: 'multi', input: inputIdx});
                }
            } else if (part instanceof CommandSlotMorph) {
                items.push({kind: 'cslot', input: inputIdx});
            } else if (part instanceof ArgMorph || part instanceof RingMorph ||
                    part instanceof ReporterBlockMorph) {
                items.push({kind: 'slot', input: inputIdx});
            } else if (part instanceof SymbolMorph) {
                items.push({
                    kind: 'symbol',
                    alts: SYMBOL_WORDS[part.name] || [[norm(part.name)]]
                });
            } else if (part instanceof StringMorph) {
                part.text.split(/\s+/).forEach(function (word) {
                    var w = norm(word);
                    if (w) {
                        items.push({
                            // units and the x: y: of coordinates can be
                            // left out (wait 1, go to 100 100)
                            kind: UNIT_WORDS[w] || /^[xy]:$/.test(word) ?
                                    'unit' : 'label',
                            word: w
                        });
                    }
                });
            }
        });
        return items;
    }

    // How a block is typed with its default values, for the suggestion
    // menu, e.g. "go to x: (0) y: (0)"
    function templateText(block) {
        var words = [];
        block.parts().forEach(function (part) {
            var subs;
            if (part instanceof MultiArgMorph) {
                if (part.slotSpec instanceof Array || part.groupInputs > 1) {
                    return;
                }
                subs = part.inputs().map(slotText);
                if (subs.length) {
                    words.push(subs.join(part.infix ? ' ' + part.infix + ' '
                        : ' '));
                }
            } else if (part instanceof CommandSlotMorph) {
                return;
            } else if (part instanceof SyntaxElementMorph) {
                words.push(slotText(part));
            } else if (part instanceof SymbolMorph) {
                words.push((SYMBOL_WORDS[part.name] || [[part.name]])[0]
                    .join(' '));
            } else if (part instanceof StringMorph &&
                    !UNIT_WORDS[norm(part.text)]) {
                words.push(part.text);
            }
        });
        return words.join(' ');
    }

    function slotText(slot) {
        var v;
        if (slot instanceof BooleanSlotMorph) {return '<>'; }
        if (slot instanceof ColorSlotMorph) {return '[red]'; }
        if (slot instanceof RingMorph || slot instanceof ReporterBlockMorph) {
            return '()';
        }
        try {
            v = slot.evaluate();
        } catch (e) {
            v = '';
        }
        if (v instanceof Array) {v = v[0]; }
        if (v === null || v === undefined || typeof v === 'object') {v = ''; }
        return slot.isNumeric ? '(' + v + ')' : '[' + v + ']';
    }

    function isMatchable(items) {
        return items.some(function (it) {
            return it.kind === 'label' || it.kind === 'symbol' ||
                it.kind === 'infix';
        });
    }

    function collectTemplates(sprite) {
        var templates = [], palette = {}, ide = sprite.parentThatIsA(IDE_Morph),
            stage = ide ? ide.stage : null;

        try {
            SpriteMorph.prototype.categories.forEach(function (cat) {
                sprite.blockTemplates(cat).forEach(function (b) {
                    if (b && b.selector) {palette[b.selector] = true; }
                });
            });
        } catch (e) {
            // palette lookup is only used to break ties
        }

        function add(block, make, isCustom) {
            var items = describeBlock(block);
            if (!isMatchable(items)) {return; }
            templates.push({
                items: items,
                make: make,
                text: templateText(block),
                color: block.color.toString(),
                type: block instanceof HatBlockMorph ? 'hat'
                    : block instanceof CommandBlockMorph ? 'command'
                        : 'reporter',
                rank: isCustom ? 2 : (palette[block.selector] ? 1 : 0)
            });
        }

        Object.keys(SpriteMorph.prototype.blocks).forEach(function (sel) {
            var info = SpriteMorph.prototype.blocks[sel], block;
            if (info.dev || (info.only && !(sprite instanceof info.only))) {
                return;
            }
            try {
                block = sprite.blockForSelector(sel, true);
            } catch (e) {
                return;
            }
            if (!block) {return; }
            add(block, function () {
                return sprite.blockForSelector(sel, true);
            });
        });

        // custom blocks: global ones and the current sprite's own
        var defs = (stage ? stage.globalBlocks : []).concat(
            sprite.allBlocks ? sprite.allBlocks(true) : sprite.customBlocks
        );
        defs.forEach(function (def) {
            try {
                add(def.blockInstance(), function () {
                    var b = def.blockInstance();
                    b.refreshDefaults(def);
                    return b;
                }, true);
            } catch (e) {
                // ignore broken definitions
            }
        });
        return templates;
    }

    // ---------------------------------------------------------------------
    // Matching a line of tokens against a template

    function seqAt(toks, i, words) {
        return words.every(function (w, k) {
            var t = toks[i + k];
            return t && t.t === 'word' && norm(t.v) === w;
        });
    }

    function sepLengthAt(toks, i, seps) {
        for (var k = 0; k < seps.length; k += 1) {
            if (seqAt(toks, i, seps[k])) {return seps[k].length; }
        }
        return 0;
    }

    // yields {slots: [{item, toks}] or [{item, list}], extra, labels}
    function matchItems(items, toks, limit) {
        var results = [];

        function step(ii, ti, slots, extra, labels) {
            if (results.length >= limit) {return; }
            if (ii === items.length) {
                if (ti === toks.length) {
                    results.push({slots: slots, extra: extra, labels: labels});
                }
                return;
            }
            var it = items[ii], n, end, parts, cur, k, len;
            switch (it.kind) {
            case 'label':
                if (seqAt(toks, ti, [it.word])) {
                    step(ii + 1, ti + 1, slots, extra, labels + 1);
                }
                return;
            case 'unit': // may be typed or left out
                if (seqAt(toks, ti, [it.word])) {
                    step(ii + 1, ti + 1, slots, extra, labels + 1);
                }
                step(ii + 1, ti, slots, extra, labels);
                return;
            case 'symbol':
                it.alts.forEach(function (words) {
                    if (seqAt(toks, ti, words)) {
                        step(ii + 1, ti + words.length, slots, extra,
                            labels + 1);
                    }
                });
                return;
            case 'skip':
            case 'cslot':
                step(ii + 1, ti, slots, extra, labels);
                return;
            case 'slot':
                for (n = 1; ti + n <= toks.length; n += 1) {
                    step(
                        ii + 1,
                        ti + n,
                        slots.concat([{item: it, toks: toks.slice(ti, ti + n)}]),
                        extra + n - 1,
                        labels
                    );
                }
                return;
            case 'multi':
                for (n = 0; ti + n <= toks.length; n += 1) {
                    step(
                        ii + 1,
                        ti + n,
                        slots.concat([{
                            item: it,
                            list: toks.slice(ti, ti + n).map(function (t) {
                                return [t];
                            })
                        }]),
                        extra,
                        labels
                    );
                }
                return;
            case 'infix':
                // a + b + c ... (at least two parts)
                for (end = ti + 1; end <= toks.length; end += 1) {
                    parts = [];
                    cur = [];
                    k = ti;
                    while (k < end) {
                        len = cur.length ? sepLengthAt(toks, k, it.seps) : 0;
                        if (len) {
                            parts.push(cur);
                            cur = [];
                            k += len;
                        } else {
                            cur.push(toks[k]);
                            k += 1;
                        }
                    }
                    parts.push(cur);
                    if (parts.length >= 2 && parts.every(function (p) {
                        return p.length > 0;
                    })) {
                        step(
                            ii + 1,
                            end,
                            slots.concat([{item: it, list: parts}]),
                            extra + parts.reduce(function (a, p) {
                                return a + p.length - 1;
                            }, 0),
                            labels + parts.length - 1
                        );
                    }
                }
                return;
            }
        }

        step(0, 0, [], 0, 0);
        return results;
    }

    function score(result, template) {
        return result.labels * 4 - result.extra * 2 + template.rank;
    }

    // ---------------------------------------------------------------------
    // Building blocks

    function Builder(sprite) {
        this.sprite = sprite;
        this.templates = collectTemplates(sprite);
        this.varNames = sprite.variables.allNames();
    }

    // all the ways the tokens could be read, best first
    Builder.prototype.matches = function (toks, types) {
        var found = [];
        this.templates.forEach(function (tpl) {
            if (types.indexOf(tpl.type) < 0) {return; }
            matchItems(tpl.items, toks, 50).forEach(function (res) {
                found.push({template: tpl, result: res, score: score(res, tpl)});
            });
        });
        return found.sort(function (a, b) {return b.score - a.score; });
    };

    // tries the best match first; if its slots can't take the values
    // (e.g. text in a pointy slot), tries the next best one.
    // The first round is picky about dropdowns, so "touching [green]?"
    // picks the colour block over the sprite one. If nothing fits, the
    // blocks that only failed on a dropdown get a second, relaxed try
    // (e.g. a variable that hasn't been made yet).
    Builder.prototype.blockFromTokens = function (toks, types, lineNo, pickyOnly) {
        var found = this.matches(toks, types).slice(0, 10), firstError = null,
            onlyPicky = [], bestFailed = -Infinity, i;
        for (i = 0; i < found.length; i += 1) {
            // much worse than a block that failed for a real reason: stop
            // (one label word less is still fine)
            if (found[i].score < bestFailed - 4) {break; }
            try {
                return this.blockFromMatch(found[i], lineNo, true);
            } catch (e) {
                if (!(e instanceof TextSnapError)) {throw e; }
                firstError = firstError || e;
                if (e.picky) {
                    onlyPicky.push(found[i]);
                } else {
                    bestFailed = Math.max(bestFailed, found[i].score);
                }
            }
        }
        // a relaxed block mustn't win over a better match that failed
        // for a real reason (like "banana" not being a colour)
        onlyPicky = pickyOnly ? [] : onlyPicky.filter(function (m) {
            return m.score >= bestFailed;
        });
        for (i = 0; i < onlyPicky.length; i += 1) {
            try {
                return this.blockFromMatch(onlyPicky[i], lineNo, false);
            } catch (e) {
                if (!(e instanceof TextSnapError)) {throw e; }
            }
        }
        if (firstError) {throw firstError; }
        return null;
    };

    Builder.prototype.blockFromMatch = function (match, lineNo, picky) {
        var block, inputs, self = this;
        block = match.template.make();
        inputs = block.inputs();
        match.result.slots.forEach(function (slot) {
            var morph = inputs[slot.item.input];
            if (slot.toks) {
                self.fill(morph, slot.toks, lineNo, picky);
            } else {
                while (morph.inputs().length < slot.list.length) {
                    morph.addInput();
                }
                while (morph.inputs().length > slot.list.length) {
                    morph.removeInput();
                }
                morph.inputs().forEach(function (sub, i) {
                    self.fill(sub, slot.list[i], lineNo, picky);
                });
            }
        });
        block.fixLayout();
        return block;
    };

    // Work out what a slot's tokens mean: a reporter block or a plain value
    Builder.prototype.expression = function (toks, slot, lineNo, picky) {
        var t = toks[0], inner, block, name;
        if (toks.length === 1 && t.t === 'str') {
            return {value: t.v};
        }
        if (toks.length === 1 && t.t === 'word') {
            return {value: t.v};
        }
        if (toks.length === 1) { // a (group) or <group>
            inner = tokenize(t.v, lineNo);
            name = t.v.trim();
            if (!inner.length) {return {value: ''}; }
            if (inner.length === 1 && inner[0].t !== 'word') {
                return this.expression(inner, slot, lineNo, picky);
            }
            block = this.blockFromTokens(inner, ['reporter'], lineNo, picky);
            if (block) {return {block: block}; }
            if (isNumber(name) || /^(true|false)$/i.test(name) ||
                    (slot instanceof InputSlotMorph &&
                        menuValue(slot, name, this.sprite) !== null)) {
                return {value: name};
            }
            if (this.varNames.indexOf(name) > -1 || !/\s/.test(name)) {
                return {block: this.sprite.variableBlock(name)};
            }
            return {value: name};
        }
        block = this.blockFromTokens(toks, ['reporter'], lineNo, picky);
        if (block) {return {block: block}; }
        name = toks.map(function (x) {return x.v; }).join(' ');
        if (this.varNames.indexOf(name) > -1) {
            return {block: this.sprite.variableBlock(name)};
        }
        if (toks.every(function (x) {return x.t === 'word'; })) {
            return {value: name};
        }
        throw new TextSnapError('I don\'t understand "' + name + '"', lineNo);
    };

    Builder.prototype.fill = function (slot, toks, lineNo, picky) {
        var exp = this.expression(toks, slot, lineNo, picky), target;
        if (exp.block) {
            if (slot instanceof RingMorph) {
                target = slot.inputs()[0];
                if (target) {
                    target.parent.replaceInput(target, exp.block);
                }
            } else {
                slot.parent.replaceInput(slot, exp.block);
            }
            return;
        }
        setLiteral(slot, exp.value, this.sprite, lineNo, picky);
    };

    // Answers a dropdown's options, or null if they can't be worked out
    function menuChoices(slot, sprite) {
        var choices = slot.choices, block = slot.parentThatIsA(BlockMorph);
        if (choices instanceof Function) {return null; }
        if (typeof choices === 'string') {
            if (choices.indexOf('ext_') === 0 || choices === 'dynamicMenu') {
                return null;
            }
            // the block isn't in a script yet, so tell it whose menu to show
            block.scriptTarget = function () {return sprite; };
            try {
                choices = slot[choices]();
            } catch (e) {
                return null;
            } finally {
                delete block.scriptTarget;
            }
        }
        return choices && typeof choices === 'object' ? choices : null;
    }

    // If text is one of a dropdown's options, answer the value Snap! uses
    function menuValue(slot, text, sprite) {
        var choices = menuChoices(slot, sprite), key;
        if (!choices) {return null; }
        for (key in choices) {
            if (Object.prototype.hasOwnProperty.call(choices, key) &&
                    key.toLowerCase() === text.toLowerCase() &&
                    !(choices[key] instanceof Function)) {
                return choices[key] instanceof Array ? choices[key]
                    : typeof choices[key] === 'object' ? null
                        : key;
            }
        }
        return null;
    }

    // Answers a Snap! Color for "red", "#ff0000", "255, 0, 0" or
    // "rgb(255, 0, 0)" (anything a web page understands), or null
    function parseColor(text) {
        var ctx = document.createElement('canvas').getContext('2d'), d;
        text = text.trim();
        if (/^\d+\s*,\s*\d+\s*,\s*\d+$/.test(text)) {
            text = 'rgb(' + text + ')';
        }
        ctx.fillStyle = '#010203';
        ctx.fillStyle = text;
        if (ctx.fillStyle === '#010203') {return null; } // not a colour
        ctx.fillRect(0, 0, 1, 1);
        d = ctx.getImageData(0, 0, 1, 1).data;
        return new Color(d[0], d[1], d[2]);
    }

    function setLiteral(slot, text, sprite, lineNo, picky) {
        var choice, color, err;
        if (slot instanceof ColorSlotMorph) {
            color = parseColor(text);
            if (!color) {
                throw new TextSnapError(
                    '"' + text + '" isn\'t a colour I know. Try a name like ' +
                        '[red], a code like [#ff8800] or numbers like ' +
                        '[255, 136, 0]',
                    lineNo
                );
            }
            slot.setContents(color);
        } else if (slot instanceof BooleanSlotMorph) {
            if (/^true$/i.test(text)) {
                slot.setContents(true);
            } else if (/^false$/i.test(text)) {
                slot.setContents(false);
            } else if (text !== '') {
                throw new TextSnapError(
                    'a pointy <boolean> slot needs true, false or a <block>',
                    lineNo
                );
            }
        } else if (slot instanceof InputSlotMorph) {
            choice = menuValue(slot, text, sprite);
            if (choice === null && text !== '' && slot.isNumeric &&
                    !isNumber(text)) {
                throw new TextSnapError(
                    'this slot needs a number, not "' + text + '"',
                    lineNo
                );
            }
            if (choice === null && text !== '' && picky && slot.isReadOnly &&
                    menuChoices(slot, sprite)) {
                err = new TextSnapError(
                    '"' + text + '" isn\'t one of the choices in that dropdown',
                    lineNo
                );
                err.picky = true;
                throw err;
            }
            slot.setContents(choice !== null ? choice : text);
        } else if (slot instanceof RingMorph) {
            if (text !== '') {
                throw new TextSnapError(
                    'this slot needs a (block) inside it',
                    lineNo
                );
            }
        } else if (slot.setContents) {
            slot.setContents(text);
        }
    }

    // ---------------------------------------------------------------------
    // Lines, indentation and scripts

    // Shortcuts: "go to (x, y)" and "glide 1 secs to (x, y)"
    function expandShortcuts(line) {
        return line.replace(
            /^(go to|glide .+ to)\s*\(\s*([^,()]+?)\s*,\s*([^,()]+?)\s*\)$/i,
            '$1 x: ($2) y: ($3)'
        );
    }

    function readLines(text) {
        var lines = [];
        text.split('\n').forEach(function (raw, i) {
            var stripped = raw.replace(/\/\/.*$/, '').replace(/\s+$/, ''),
                indent = stripped.match(/^\s*/)[0].replace(/\t/g, '    ').length;
            lines.push({
                n: i + 1,
                indent: indent,
                text: expandShortcuts(stripped.trim()),
                blank: raw.trim() === '',
                comment: raw.trim() !== '' && stripped.trim() === ''
            });
        });
        return lines;
    }

    // Groups lines into scripts (split at blank lines) and nested bodies.
    // Each script also keeps its lines as typed (raw), comments and all.
    function parseScripts(text) {
        var lines = readLines(text), rawLines = text.split('\n'), scripts = [],
            i = 0, chunk, first, last;

        function parseSeq(seq, indent) {
            var nodes = [], node, line;
            while (seq.length && seq[0].indent >= indent) {
                line = seq[0];
                if (line.indent > indent) {
                    throw new TextSnapError(
                        'this line is indented but the block above it ' +
                            'has no C-shaped slot to go in',
                        line.n
                    );
                }
                seq.shift();
                if (/^end$/i.test(line.text)) {continue; }
                node = {line: line, bodies: [], hasElse: false};
                if (seq.length && seq[0].indent > indent) {
                    node.bodies.push(parseSeq(seq, seq[0].indent));
                }
                while (seq.length && seq[0].indent === indent &&
                        /^else$/i.test(seq[0].text)) {
                    seq.shift();
                    node.hasElse = true;
                    if (!node.bodies.length) {node.bodies.push([]); }
                    node.bodies.push(
                        seq.length && seq[0].indent > indent ?
                                parseSeq(seq, seq[0].indent)
                                : []
                    );
                }
                nodes.push(node);
            }
            return nodes;
        }

        while (i < lines.length) {
            while (i < lines.length && lines[i].blank) {i += 1; }
            chunk = [];
            first = i;
            last = i;
            while (i < lines.length && !(lines[i].blank &&
                    (i + 1 >= lines.length || lines[i + 1].indent === 0 ||
                        lines[i + 1].blank))) {
                if (!lines[i].blank) {
                    last = i;
                    if (!lines[i].comment) {chunk.push(lines[i]); }
                }
                i += 1;
            }
            if (chunk.length) {
                scripts.push({
                    nodes: parseSeq(chunk, chunk[0].indent),
                    raw: rawLines.slice(first, last + 1).join('\n')
                });
            }
        }
        return scripts;
    }

    Builder.prototype.buildSeq = function (nodes, isTop) {
        var self = this, first = null, prev = null;
        nodes.forEach(function (node, idx) {
            var toks, block, cslots, n = node.line.n;
            toks = tokenize(node.line.text, n);
            if (node.hasElse) {toks.push({t: 'word', v: 'else'}); }
            block = self.blockFromTokens(
                toks,
                isTop && idx === 0 && nodes.length === 1 && !node.bodies.length ?
                        ['hat', 'command', 'reporter']
                        : isTop && idx === 0 ? ['hat', 'command']
                            : ['command'],
                n
            );
            if (!block) {
                throw new TextSnapError(
                    'I can\'t find a block that says "' + node.line.text +
                        '"' + self.suggest(toks),
                    n
                );
            }
            cslots = block.inputs().filter(function (inp) {
                return inp instanceof CommandSlotMorph;
            });
            if (node.bodies.length > cslots.length) {
                throw new TextSnapError(
                    'the lines under this one are indented, but "' +
                        node.line.text + '" has ' +
                        (cslots.length || 'no') + ' C-shaped slot' +
                        (cslots.length === 1 ? '' : 's'),
                    n
                );
            }
            node.bodies.forEach(function (body, k) {
                var inner = self.buildSeq(body, false);
                if (inner) {cslots[k].nestedBlock(inner); }
            });
            if (prev) {
                prev.nextBlock(block);
            } else {
                first = block;
            }
            prev = block;
        });
        return first;
    };

    Builder.prototype.suggest = function (toks) {
        var first = toks[0] && toks[0].t === 'word' ? norm(toks[0].v) : null,
            seen = {}, names = [];
        if (!first) {return ''; }
        this.templates.forEach(function (tpl) {
            var text;
            if (tpl.items[0].kind !== 'label' || tpl.items[0].word !== first) {
                return;
            }
            text = tpl.items.map(function (it) {
                return it.kind === 'label' ? it.word
                    : it.kind === 'symbol' ? it.alts[0].join(' ')
                        : it.kind === 'slot' || it.kind === 'multi' ? '( )'
                            : '';
            }).filter(Boolean).join(' ');
            if (!seen[text]) {
                seen[text] = true;
                names.push(text);
            }
        });
        return names.length ?
                '. Did you mean: ' + names.slice(0, 5).join(' | ') + ' ?'
                : '';
    };

    function currentIDE() {
        return typeof world !== 'undefined' && world &&
            world.children.find(function (m) {return m instanceof IDE_Morph; });
    }

    // What the text box knows about each sprite's scripts, in the order
    // they're written: {top, canon, raw}. canon is the script as text when
    // it was last looked at, raw is how it's written in the box (your own
    // spacing and comments).
    var links = new WeakMap();

    function bottomOf(scripts) {
        return scripts.children.reduce(function (bottom, m) {
            return m instanceof BlockMorph ?
                    Math.max(bottom, m.fullBounds().bottom()) : bottom;
        }, scripts.top());
    }

    // Makes the current sprite's scripts match the text. Scripts that
    // didn't change are left alone, changed ones are swapped for the new
    // version in the same spot, new ones go below and ones that were taken
    // out of the text are removed. Nothing changes if any line has a mistake.
    function build(text) {
        var ide = currentIDE(), sprite, builder, chunks, scripts, old, used,
            plan, y, last = null,
            result = {added: 0, changed: 0, removed: 0};
        if (!ide) {throw new TextSnapError('Snap! isn\'t ready yet'); }
        sprite = ide.currentSprite;
        scripts = sprite.scripts;
        builder = new Builder(sprite);
        chunks = parseScripts(text).map(function (chunk) {
            return {top: builder.buildSeq(chunk.nodes, true), raw: chunk.raw};
        }).filter(function (chunk) {return chunk.top; });

        // only the ones still on their own in the scripting area count
        old = (links.get(sprite) || []).filter(function (link) {
            return link.top.parent === scripts;
        });
        used = old.map(function () {return false; });

        // a script whose text didn't change keeps its blocks
        plan = chunks.map(function (chunk) {
            var text = scriptText(chunk.top),
                i = old.findIndex(function (link, j) {
                    return !used[j] && scriptText(link.top) === text;
                });
            if (i > -1) {
                used[i] = true;
                return {top: old[i].top, keep: i, raw: chunk.raw};
            }
            return {top: chunk.top, raw: chunk.raw};
        });

        // a changed script takes the place of an old one from the same
        // part of the text (between the same unchanged neighbours)
        plan.forEach(function (step, k) {
            var lo = -1, hi = old.length, j;
            if (step.keep !== undefined) {return; }
            for (j = k - 1; j >= 0; j -= 1) {
                if (plan[j].keep !== undefined) {lo = plan[j].keep; break; }
            }
            for (j = k + 1; j < plan.length; j += 1) {
                if (plan[j].keep !== undefined) {hi = plan[j].keep; break; }
            }
            for (j = lo + 1; j < hi; j += 1) {
                if (!used[j]) {
                    used[j] = true;
                    step.at = old[j].top.topLeft();
                    result.changed += 1;
                    return;
                }
            }
            result.added += 1;
        });

        // take away the old versions and the ones no longer in the text
        old.forEach(function (link) {
            if (!plan.some(function (step) {return step.top === link.top; })) {
                link.top.destroy();
            }
        });
        result.removed = old.length - result.changed -
            plan.filter(function (step) {return step.keep !== undefined; })
                .length;

        function put(step, position) {
            var top = step.top;
            // new blocks start out stuck in place (like the ones in the
            // palette), so make them draggable the way a dropped block is
            top.allChildren().forEach(function (m) {
                if (m instanceof BlockMorph) {
                    m.isDraggable = true;
                    m.isTemplate = false;
                }
            });
            scripts.add(top);
            top.setPosition(position);
            top.allComments().forEach(function (c) {c.align(top); });
            last = top;
        }

        // changed scripts first, so new ones can go below everything
        plan.forEach(function (step) {
            if (step.at) {put(step, step.at); }
        });
        y = bottomOf(scripts) + 20;
        plan.forEach(function (step) {
            if (step.keep === undefined && !step.at) {
                put(step, new Point(scripts.left() + 20, y));
                y = step.top.fullBounds().bottom() + 20;
            }
        });
        scripts.adjustBounds();
        if (last) {last.scrollIntoView(); }
        try {
            sprite.recordUserEdit('scripts', 'block', 'drop');
        } catch (e) {
            // older Snap! versions
        }
        links.set(sprite, plan.map(function (step) {
            return {top: step.top, canon: scriptText(step.top), raw: step.raw};
        }));
        return result;
    }

    // ---------------------------------------------------------------------
    // Turning blocks back into text, so a script can be edited as text

    // text in [brackets], or "quotes" if it has a ] in it
    function textValue(text) {
        return text.indexOf(']') < 0 ? '[' + text + ']' : '"' + text + '"';
    }

    // How one input of a block is typed. With tidy, plain numbers and
    // single words go without brackets (say hello, wait 2 secs).
    function valueText(input, tidy) {
        var v, contents;
        if (input instanceof RingMorph) {
            contents = input.contents();
            return contents instanceof ReporterBlockMorph ?
                    valueText(contents, tidy) : '()';
        }
        if (input instanceof ReporterBlockMorph) {
            if (input.selector === 'reportGetVar') {
                return '(' + input.blockSpec + ')';
            }
            return input.isPredicate ? '<' + inlineText(input, tidy) + '>'
                : '(' + inlineText(input, tidy) + ')';
        }
        if (input.argMorph) { // a variadic input with a list dropped on it
            return valueText(input.argMorph(), tidy);
        }
        if (input instanceof MultiArgMorph) {
            return input.inputs().map(function (each) {
                return valueText(each, tidy);
            }).join(input.infix ? ' ' + input.infix + ' ' : ' ');
        }
        if (input instanceof BooleanSlotMorph) {
            v = input.evaluate();
            return v === true ? '<true>' : v === false ? '<false>' : '<>';
        }
        if (input instanceof ColorSlotMorph) {
            v = input.evaluate();
            return '[' + v.r + ', ' + v.g + ', ' + v.b + ']';
        }
        try {
            v = input.evaluate();
        } catch (e) {
            v = '';
        }
        if (v instanceof Array) {v = v[0]; } // a dropdown choice
        if (v === null || v === undefined || typeof v === 'object') {v = ''; }
        v = String(v);
        if (input.isNumeric && isNumber(v)) {return v; }
        if (tidy && (isNumber(v) || /^[A-Za-z][\w'!.\-]*$/.test(v))) {
            return v;
        }
        return textValue(v);
    }

    // a reporter on one line, without its brackets
    function inlineText(block, tidy) {
        return blockLines(block, 0, tidy).join(' ');
    }

    // the "else if" parts of Snap!'s newer "if" block, as else + nested ifs
    function elseIfLines(groups, depth, tidy) {
        var pad = INDENT.repeat(depth), first = groups[0], lines = [],
            cond = first.cond;
        if (cond instanceof BooleanSlotMorph && cond.evaluate() === true) {
            // "else if <true>" is the same as a plain "else"
            lines.push(pad + 'else');
            return lines.concat(seqLines(first.body, depth + 1, tidy));
        }
        lines.push(pad + 'else');
        lines.push(INDENT.repeat(depth + 1) + 'if ' +
            (tidy && cond instanceof ReporterBlockMorph && cond.isPredicate ?
                    inlineText(cond, tidy) : valueText(cond, tidy)));
        lines = lines.concat(seqLines(first.body, depth + 2, tidy));
        if (groups.length > 1) {
            lines = lines.concat(elseIfLines(groups.slice(1), depth + 1, tidy));
        }
        return lines;
    }

    function isElseIfs(part) {
        return part instanceof MultiArgMorph &&
            (part.slotSpec instanceof Array || part.groupInputs > 1);
    }

    // one block (and what's inside its C-shaped slots) as lines of text
    function blockLines(block, depth, tidy) {
        var lines = [], words = [], pad = INDENT.repeat(depth),
            parts = block.parts();

        function flush() {
            if (words.length) {
                lines.push(pad + words.join(' '));
                words = [];
            }
        }

        // is nothing typed after parts[k] on the same line?
        function endsLine(k) {
            var j;
            for (j = k + 1; j < parts.length; j += 1) {
                if (parts[j] instanceof CommandSlotMorph || isElseIfs(parts[j])) {
                    return true;
                }
                if (parts[j] instanceof MultiArgMorph &&
                        !parts[j].inputs().length) {
                    continue;
                }
                if (parts[j] instanceof SyntaxElementMorph ||
                        parts[j] instanceof StringMorph ||
                        parts[j] instanceof SymbolMorph) {
                    return false;
                }
            }
            return true;
        }

        parts.forEach(function (part, k) {
            var ins, groups = [], i, text;
            if (isElseIfs(part)) {
                ins = part.inputs();
                for (i = 0; i + 1 < ins.length; i += 2) {
                    groups.push({
                        cond: ins[i],
                        body: ins[i + 1] instanceof CommandSlotMorph ?
                                ins[i + 1].nestedBlock() : null
                    });
                }
                if (groups.length) {
                    flush();
                    lines = lines.concat(elseIfLines(groups, depth, tidy));
                }
            } else if (part instanceof CommandSlotMorph) {
                flush();
                lines = lines.concat(
                    seqLines(part.nestedBlock(), depth + 1, tidy)
                );
            } else if (tidy && !(block instanceof ReporterBlockMorph) &&
                    part instanceof ReporterBlockMorph && part.isPredicate &&
                    endsLine(k)) {
                // a condition at the end of the line needs no < >:
                // if (score) = 1
                words.push(inlineText(part, tidy));
            } else if (part instanceof SyntaxElementMorph) {
                text = valueText(part, tidy);
                if (text) {words.push(text); }
            } else if (part instanceof SymbolMorph) {
                words.push((SYMBOL_WORDS[part.name] || [[part.name]])[0]
                    .join(' '));
            } else if (part instanceof StringMorph &&
                    !(tidy && UNIT_WORDS[norm(part.text)])) {
                words.push(part.text);
            }
        });
        flush();
        return lines;
    }

    // a block and all the blocks under it
    function seqLines(block, depth, tidy) {
        var lines = [];
        while (block) {
            lines = lines.concat(blockLines(block, depth, tidy));
            block = block.nextBlock ? block.nextBlock() : null;
        }
        return lines;
    }

    // the script as text with every bracket written out
    function scriptText(top) {
        return seqLines(top, 0).join('\n');
    }

    // The script as text the way you'd type it, with fewer brackets. Used
    // only if it turns back into exactly the same blocks.
    function tidyText(top) {
        var full = scriptText(top),
            tidy = seqLines(top, 0, true).join('\n'),
            builder = colorBuilder(),
            chunks, rebuilt;
        if (tidy === full || !builder) {return full; }
        try {
            chunks = parseScripts(tidy);
            rebuilt = chunks.length === 1 &&
                builder.buildSeq(chunks[0].nodes, true);
        } catch (e) {
            return full;
        }
        return rebuilt && scriptText(rebuilt) === full ? tidy : full;
    }

    // ---------------------------------------------------------------------
    // Colouring: each line the block's colour, once it's recognised

    var cachedBuilder = null;

    function colorBuilder() {
        var ide = currentIDE(), sprite = ide && ide.currentSprite;
        if (!sprite) {return null; }
        // rebuild now and then so new variables and custom blocks show up
        if (!cachedBuilder || cachedBuilder.sprite !== sprite ||
                Date.now() - cachedBuilder.made > 3000) {
            cachedBuilder = new Builder(sprite);
            cachedBuilder.made = Date.now();
        }
        return cachedBuilder;
    }

    function lineColor(builder, text) {
        var block;
        text = expandShortcuts(text.replace(/\/\/.*$/, '').trim());
        if (text === '') {return null; }
        if (/^(else|end)$/i.test(text)) {
            return SpriteMorph.prototype.blockColor.control.toString();
        }
        try {
            block = builder.blockFromTokens(
                tokenize(text),
                ['hat', 'command', 'reporter']
            );
        } catch (e) {
            return null;
        }
        return block ? block.color.toString() : null;
    }

    function escapeHTML(text) {
        return text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    }

    function highlight(text) {
        var builder = colorBuilder();
        return text.split('\n').map(function (line) {
            var m = line.match(/^(\s*)(.*?)(\s*\/\/.*)?$/),
                color = builder && lineColor(builder, line),
                html = escapeHTML(m[1]);
            if (m[2]) {
                html += color ?
                        '<span style="background:' + color +
                            ';color:#fff;border-radius:3px">' +
                            escapeHTML(m[2]) + '</span>'
                        : escapeHTML(m[2]);
            }
            if (m[3]) {
                html += '<span style="color:#888">' + escapeHTML(m[3]) +
                    '</span>';
            }
            return html;
        }).join('\n') + '\n';
    }

    // ---------------------------------------------------------------------
    // Suggestions, like Sublime: blocks and variables that fit what's typed

    // the innermost bracket that's still open in text, or null
    function openBracket(text) {
        var stack = [], i, c;
        for (i = 0; i < text.length; i += 1) {
            c = text[i];
            if (stack.length && stack[stack.length - 1].c === '[') {
                if (c === ']') {stack.pop(); }
            } else if (c === '"') {
                i = text.indexOf('"', i + 1);
                if (i < 0) {return {c: '"', i: text.length}; }
            } else if (c === '(' || c === '[' || opensAngle(text, i)) {
                stack.push({c: c, i: i});
            } else if ((c === ')' && stack.length &&
                    stack[stack.length - 1].c === '(') ||
                    (c === '>' && stack.length &&
                        stack[stack.length - 1].c === '<' &&
                        !/\s/.test(text[i - 1]))) {
                stack.pop();
            }
        }
        return stack.length ? stack[stack.length - 1] : null;
    }

    // 3: starts the same, 2: each typed word starts one of the block's
    // words, in order (its default values don't count)
    function fit(typed, text) {
        var words, k = 0;
        typed = typed.toLowerCase().trim();
        text = text.toLowerCase();
        if (!typed || isNumber(typed)) {return 0; }
        if (text.indexOf(typed) === 0) {return 3; }
        words = text.split(/\s+/).filter(function (w) {
            return !/^[(\[<]/.test(w);
        });
        return typed.split(/\s+/).every(function (w) {
            while (k < words.length) {
                k += 1;
                if (words[k - 1].indexOf(w) === 0) {return true; }
            }
            return false;
        }) ? 2 : 0;
    }

    // Suggestions for the text before the caret on the current line.
    // Each says what to put in, and from where (an offset into before).
    function suggestions(builder, before) {
        var indent = before.match(/^\s*/)[0].length,
            open = openBracket(before),
            from, frag, types, closer, list = [], seen = {},
            word = before.match(/[^\s()<>\[\]"]+$/),
            varFrom, inSlot;

        if (/\/\//.test(before)) {return []; } // in a comment
        if (open && (open.c === '[' || open.c === '"')) {return []; } // text
        inSlot = !!open;
        if (inSlot) {
            from = open.i + 1;
            types = ['reporter'];
            closer = open.c === '(' ? ')' : '>';
        } else {
            from = indent;
            types = ['hat', 'command'];
            closer = '';
        }
        frag = before.slice(from);

        // variables: the word being typed becomes (name)
        if (word) {
            varFrom = before.length - word[0].length;
            builder.varNames.forEach(function (name) {
                if (name.toLowerCase().indexOf(word[0].toLowerCase()) === 0 &&
                        (varFrom > from || inSlot || !seen[name])) {
                    seen[name] = true;
                    list.push({
                        label: '(' + name + ')',
                        insert: inSlot && varFrom === from ? name
                            : '(' + name + ')',
                        closer: inSlot && varFrom === from ? closer : '',
                        from: varFrom,
                        color: SpriteMorph.prototype.blockColor.variables
                            .toString(),
                        score: varFrom > from || inSlot ? 5 : 1
                    });
                }
            });
        }

        // blocks: whatever's typed so far is replaced by the whole block
        if (frag.trim()) {
            builder.templates.forEach(function (tpl) {
                var s;
                if (types.indexOf(tpl.type) < 0 || tpl.rank < 1 ||
                        seen['b:' + tpl.text]) {
                    return;
                }
                s = fit(frag, tpl.text);
                if (s) {
                    seen['b:' + tpl.text] = true;
                    list.push({
                        label: tpl.text,
                        insert: tpl.text,
                        closer: closer,
                        from: from,
                        color: tpl.color,
                        isBlock: true,
                        score: s + tpl.rank / 10
                    });
                }
            });
        }
        return list.sort(function (a, b) {
            return b.score - a.score || a.label.length - b.label.length;
        }).slice(0, 8);
    }

    // does this line start a C-shaped block (so the next line goes inside)?
    function opensBody(builder, line) {
        var block;
        line = expandShortcuts(line.replace(/\/\/.*$/, '').trim());
        if (/^else$/i.test(line)) {return true; }
        if (!line) {return false; }
        try {
            block = builder.blockFromTokens(tokenize(line), ['hat', 'command']);
        } catch (e) {
            return false;
        }
        return !!block && block.inputs().some(function (inp) {
            return inp instanceof CommandSlotMorph;
        });
    }

    // ---------------------------------------------------------------------
    // The panel

    var EXAMPLE = [
        '// Type blocks the way they read in Snap!, one per line.',
        '// Indent the blocks that go inside a C-shaped block.',
        'when green flag clicked',
        'go to x: 0 y: 0',
        'point in direction 90',
        'repeat 10',
        '    move 10',
        '    turn right 36',
        'say Done! for 2'
    ].join('\n');

    var INDENT = '    ';

    var panel, textarea, colors, status, editScript = null;

    // text typed since the last Add, per sprite. While there is some, the
    // box doesn't rewrite it when blocks change (it only adds new scripts)
    var drafts = new WeakMap();

    // the sprite's scripts, top to bottom
    function scriptsOf(sprite) {
        return sprite.scripts.children.filter(function (m) {
            return m instanceof BlockMorph;
        }).sort(function (a, b) {
            return a.top() - b.top() || a.left() - b.left();
        });
    }

    function linkedText(list) {
        return list.map(function (link) {return link.raw; }).join('\n\n');
    }

    // Brings what the text box knows up to date with the blocks, after
    // they've been changed with the mouse. Answers the scripts that are new.
    // With keepTyped, scripts that changed or went away are left as typed.
    function pullFromBlocks(sprite, keepTyped) {
        var list = links.get(sprite), tops = scriptsOf(sprite), fresh = [],
            changed = false;
        if (!list) {
            list = [];
            changed = true;
        }
        if (!keepTyped) {
            list = list.filter(function (link) {
                var text;
                if (tops.indexOf(link.top) < 0) {
                    changed = true; // deleted, or dropped onto another script
                    return false;
                }
                text = scriptText(link.top);
                if (text !== link.canon) {
                    link.canon = text;
                    link.raw = tidyText(link.top);
                    changed = true;
                }
                return true;
            });
        }
        tops.forEach(function (top) {
            var text;
            if (!list.some(function (link) {return link.top === top; })) {
                text = scriptText(top);
                fresh.push({top: top, canon: text, raw: tidyText(top)});
            }
        });
        links.set(sprite, list.concat(fresh));
        return {changed: changed || fresh.length > 0, fresh: fresh};
    }

    function loadSetting(key) {
        try {
            return localStorage.getItem(key);
        } catch (e) {
            return null;
        }
    }

    function saveSetting(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch (e) {
            // not saved, that's fine
        }
    }

    function css(el, styles) {
        Object.keys(styles).forEach(function (k) {el.style[k] = styles[k]; });
        return el;
    }

    function button(label, onClick) {
        var b = css(document.createElement('button'), {
            font: '13px sans-serif',
            padding: '4px 10px',
            border: '1px solid #888',
            borderRadius: '4px',
            background: '#e8e8e8',
            color: '#222',
            cursor: 'pointer',
            marginRight: '6px'
        });
        b.textContent = label;
        b.addEventListener('click', onClick);
        return b;
    }

    function setStatus(text, isError) {
        status.textContent = text;
        status.style.color = isError ? '#ff8a80' : '#b9f6ca';
    }

    function plural(n) {
        return n + ' script' + (n === 1 ? '' : 's');
    }

    function run() {
        var result, done = [];
        try {
            result = build(textarea.value);
            drafts.delete(currentIDE().currentSprite); // the blocks match now
            if (result.added) {done.push('added ' + plural(result.added)); }
            if (result.changed) {
                done.push('updated ' + plural(result.changed));
            }
            if (result.removed) {
                done.push('removed ' + plural(result.removed));
            }
            setStatus(done.length ?
                    done.join(', ').replace(/^./, function (c) {
                        return c.toUpperCase();
                    }) + '.'
                    : 'The blocks already match the text.');
        } catch (e) {
            if (e instanceof TextSnapError) {
                setStatus(e.message, true);
            } else {
                setStatus('Something went wrong: ' + e.message, true);
                console.error(e);
            }
        }
    }

    // Replaces part of the text the way typing would, so Cmd+Z still works
    function replaceText(start, end, text) {
        textarea.focus();
        textarea.setSelectionRange(start, end);
        if (text === '' && start === end) {return; }
        // (inserting '' would make Chrome delete one character too many)
        if (!(text === '' ? document.execCommand('delete', false)
                : document.execCommand('insertText', false, text))) {
            textarea.setRangeText(text, start, end, 'end');
            textarea.dispatchEvent(new Event('input'));
        }
    }

    // the start and end of the whole lines the selection touches
    function selectedLines() {
        var v = textarea.value,
            s = textarea.selectionStart,
            e = textarea.selectionEnd,
            end;
        if (e > s && v[e - 1] === '\n') {e -= 1; } // don't take the next line
        end = v.indexOf('\n', e);
        return {
            start: v.lastIndexOf('\n', s - 1) + 1,
            end: end < 0 ? v.length : end
        };
    }

    function shiftLines(outdent) {
        var r = selectedLines(),
            lines = textarea.value.slice(r.start, r.end).split('\n'),
            text = lines.map(function (line) {
                return outdent ? line.replace(/^( {1,4}|\t)/, '')
                    : (line.trim() ? INDENT + line : line);
            }).join('\n');
        replaceText(r.start, r.end, text);
        textarea.setSelectionRange(r.start, r.start + text.length);
    }

    function makePanel() {
        var bar, title, editor, fillButton, actions, popup, colorTimer,
            shownSprite = null,
            items = [], picked = 0, quiet = false,
            geom = null, docked = loadSetting('text-snap-docked') === 'true',
            minimized = false, handles = [];

        try {
            geom = JSON.parse(loadSetting('text-snap-geom'));
        } catch (e) {
            geom = null;
        }
        if (!geom || !geom.width) {
            geom = {width: 400, height: 380};
            geom.left = window.innerWidth - geom.width - 12;
            geom.top = window.innerHeight - geom.height - 12;
        }

        panel = css(document.createElement('div'), {
            position: 'fixed',
            zIndex: 10000,
            display: 'flex',
            flexDirection: 'column',
            boxSizing: 'border-box',
            background: '#2b2b2b',
            border: '1px solid #555',
            borderRadius: '8px',
            boxShadow: '0 4px 16px rgba(0,0,0,.4)',
            padding: '8px',
            font: '13px sans-serif',
            color: '#eee'
        });

        bar = css(document.createElement('div'), {
            display: 'flex',
            alignItems: 'center',
            marginBottom: '6px',
            cursor: 'move',
            userSelect: 'none'
        });
        title = css(document.createElement('strong'), {flex: '1'});
        title.textContent = 'Type blocks';
        bar.appendChild(title);
        fillButton = button('', function () {
            docked = !docked;
            saveSetting('text-snap-docked', docked);
            place();
        });
        fillButton.title = 'Cover the scripting area, or float as a window';
        bar.appendChild(fillButton);
        bar.appendChild(button('–', function () {
            minimized = !minimized;
            editor.style.display = minimized ? 'none' : '';
            actions.style.display = minimized ? 'none' : '';
            place();
        }));
        panel.appendChild(bar);

        // The textarea's own text is invisible; what you see is the
        // coloured copy behind it, so each line can show its block colour.
        editor = css(document.createElement('div'), {
            position: 'relative',
            flex: '1',
            minHeight: '0',
            background: '#1e1e1e',
            border: '1px solid #555',
            borderRadius: '4px'
        });
        var shared = {
            position: 'absolute',
            top: '0',
            left: '0',
            width: '100%',
            height: '100%',
            boxSizing: 'border-box',
            margin: '0',
            padding: '6px',
            border: '0',
            font: '13px/1.4 Menlo, Consolas, monospace',
            letterSpacing: 'normal',
            whiteSpace: 'pre',
            tabSize: 4
        };
        colors = css(document.createElement('pre'), Object.assign({
            overflow: 'hidden',
            pointerEvents: 'none',
            color: '#f0f0f0'
        }, shared));
        editor.appendChild(colors);

        textarea = css(document.createElement('textarea'), Object.assign({
            background: 'transparent',
            color: 'transparent',
            caretColor: '#fff',
            overflow: 'auto',
            overflowWrap: 'normal',
            outline: 'none',
            resize: 'none'
        }, shared));
        textarea.spellcheck = false;
        textarea.wrap = 'off';
        // keep Grammarly and similar extensions out of the code box
        textarea.setAttribute('data-gramm', 'false');
        textarea.setAttribute('data-gramm_editor', 'false');
        textarea.setAttribute('data-enable-grammarly', 'false');
        // the example shown in an empty box, in grey
        document.head.appendChild(document.createElement('style')).textContent =
            'textarea[data-text-snap]::placeholder { color: #707070; }';
        textarea.setAttribute('data-text-snap', '');
        textarea.placeholder = EXAMPLE;
        editor.appendChild(textarea);

        // the suggestion menu
        popup = css(document.createElement('div'), {
            position: 'absolute',
            zIndex: 2,
            display: 'none',
            minWidth: '200px',
            maxWidth: '90%',
            background: '#252526',
            border: '1px solid #555',
            borderRadius: '4px',
            boxShadow: '0 4px 12px rgba(0,0,0,.5)',
            font: '13px Menlo, Consolas, monospace',
            overflow: 'hidden'
        });
        editor.appendChild(popup);
        panel.appendChild(editor);

        function syncScroll() {
            colors.scrollTop = textarea.scrollTop;
            colors.scrollLeft = textarea.scrollLeft;
        }

        function recolor() {
            colors.innerHTML = highlight(textarea.value);
            syncScroll();
        }

        // -- suggestion menu

        function hidePopup() {
            popup.style.display = 'none';
            items = [];
        }

        function drawPopup() {
            popup.innerHTML = '';
            items.forEach(function (item, i) {
                var row = css(document.createElement('div'), {
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '3px 8px',
                    cursor: 'pointer',
                    whiteSpace: 'pre',
                    color: '#f0f0f0',
                    background: i === picked ? '#094771' : 'transparent'
                }),
                    chip = css(document.createElement('span'), {
                        flex: 'none',
                        width: '10px',
                        height: '10px',
                        borderRadius: '2px',
                        background: item.color
                    }),
                    label = document.createElement('span');
                label.textContent = item.label;
                row.appendChild(chip);
                row.appendChild(label);
                // mousedown, not click, so the text box keeps the caret
                row.addEventListener('mousedown', function (e) {
                    e.preventDefault();
                    picked = i;
                    accept();
                });
                popup.appendChild(row);
            });
            if (items.length) {
                var hint = css(document.createElement('div'), {
                    padding: '2px 8px',
                    color: '#888',
                    font: '11px sans-serif',
                    borderTop: '1px solid #3a3a3a'
                });
                hint.textContent = 'Tab to pick · ↑↓ to choose · Esc to close';
                popup.appendChild(hint);
            }
        }

        function showPopup() {
            var builder = colorBuilder(),
                s = textarea.selectionStart,
                v = textarea.value,
                lineStart = v.lastIndexOf('\n', s - 1) + 1,
                before = v.slice(lineStart, s),
                style = getComputedStyle(textarea),
                ctx = document.createElement('canvas').getContext('2d'),
                row = v.slice(0, s).split('\n').length - 1,
                lineHeight = parseFloat(style.lineHeight),
                charWidth, top, left;
            if (!builder || s !== textarea.selectionEnd) {
                hidePopup();
                return;
            }
            items = suggestions(builder, before).map(function (item) {
                item.from += lineStart;
                return item;
            });
            picked = 0;
            if (!items.length) {
                hidePopup();
                return;
            }
            drawPopup();
            ctx.font = style.font;
            charWidth = ctx.measureText('MMMMMMMMMM').width / 10;
            top = 6 + (row + 1) * lineHeight - textarea.scrollTop + 2;
            left = 6 + before.length * charWidth - textarea.scrollLeft;
            popup.style.display = '';
            // keep the menu inside the box: above the line if no room below
            if (top + popup.offsetHeight > editor.clientHeight &&
                    top - lineHeight - popup.offsetHeight > 0) {
                top = top - lineHeight - popup.offsetHeight - 4;
            }
            left = Math.max(0, Math.min(
                left,
                editor.clientWidth - popup.offsetWidth
            ));
            popup.style.top = top + 'px';
            popup.style.left = left + 'px';
        }

        function accept() {
            var item = items[picked], start, field, s = textarea.selectionStart,
                insert;
            if (!item) {return; }
            // close the bracket, unless it's closed already
            insert = item.insert +
                (item.closer && textarea.value[s] !== item.closer ?
                        item.closer : '');
            hidePopup();
            quiet = true;
            replaceText(item.from, s, insert);
            quiet = false;
            // select the first value in the new block, so typing replaces it
            if (item.isBlock) {
                start = item.from;
                field = /[(\[<]([^()\[\]<>]*)[)\]>]/.exec(item.insert);
                if (field) {
                    start += field.index + 1;
                    textarea.setSelectionRange(start, start + field[1].length);
                }
            }
        }

        // Tab in the middle of a line jumps to the next value in it, and
        // after the last one to the end of the line
        function nextField() {
            var v = textarea.value,
                s = textarea.selectionEnd,
                end = v.indexOf('\n', s),
                rest,
                field;
            end = end < 0 ? v.length : end;
            rest = v.slice(s, end);
            field = /[(\[<]([^()\[\]<>]*)[)\]>]/.exec(rest);
            if (field) {
                s += field.index + 1;
                textarea.setSelectionRange(s, s + field[1].length);
                return true;
            }
            if (s < end) {
                textarea.setSelectionRange(end, end);
                return true;
            }
            return false;
        }

        // -- typing

        textarea.addEventListener('scroll', function () {
            syncScroll();
            hidePopup();
        });
        textarea.addEventListener('input', function () {
            drafts.set(shownSprite, textarea.value);
            colors.innerHTML = escapeHTML(textarea.value) + '\n';
            syncScroll();
            clearTimeout(colorTimer);
            colorTimer = setTimeout(recolor, 250);
            if (quiet) {
                hidePopup();
            } else {
                showPopup();
            }
        });
        textarea.addEventListener('blur', hidePopup);
        textarea.addEventListener('mousedown', hidePopup);
        textarea.addEventListener('keydown', function (e) {
            var v = textarea.value,
                s = textarea.selectionStart,
                lineStart = v.lastIndexOf('\n', s - 1) + 1,
                line = v.slice(lineStart, s),
                indent, builder;
            e.stopPropagation(); // keep Snap! from seeing our typing

            function lineEnd() {
                var end = v.indexOf('\n', s);
                return end < 0 ? v.length : end;
            }

            // is the caret on an empty line, right under a line of code?
            function endsScript() {
                var prevStart = v.lastIndexOf('\n', lineStart - 2) + 1;
                return lineStart > 0 && s === textarea.selectionEnd &&
                    v.slice(lineStart, lineEnd()).trim() === '' &&
                    v.slice(prevStart, lineStart - 1).trim() !== '';
            }

            if (items.length) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    picked = (picked + (e.key === 'ArrowDown' ? 1 : -1) +
                        items.length) % items.length;
                    drawPopup();
                    return;
                }
                if (e.key === 'Tab' && !e.shiftKey) {
                    e.preventDefault();
                    accept();
                    return;
                }
                if (e.key === 'Escape') {
                    e.preventDefault();
                    hidePopup();
                    return;
                }
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' ||
                        e.key === 'Enter' || e.key === 'Home' ||
                        e.key === 'End') {
                    hidePopup();
                }
            }

            if (e.key === 'Tab') {
                e.preventDefault();
                quiet = true;
                if (e.shiftKey) {
                    shiftLines(true);
                } else if (v.slice(s, textarea.selectionEnd).indexOf('\n') > -1) {
                    shiftLines(false); // several lines highlighted
                } else if (line.trim() && nextField()) {
                    // jumped to the next value
                } else {
                    replaceText(s, textarea.selectionEnd, INDENT);
                }
                quiet = false;
            } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                run();
            } else if (e.key === 'Backspace' && s === textarea.selectionEnd &&
                    /^ +$/.test(line)) {
                // in the indent, take away a whole level at a time
                e.preventDefault();
                quiet = true;
                replaceText(s - (line.length % INDENT.length || INDENT.length),
                    s, '');
                quiet = false;
            } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey &&
                    endsScript()) {
                // Enter on an empty line after a script: the script is done,
                // so start the next one at the left and update the blocks
                e.preventDefault();
                quiet = true;
                replaceText(lineStart, lineEnd(), '\n');
                quiet = false;
                run();
            } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
                // keep the indent, and go one further inside C-shaped blocks
                e.preventDefault();
                builder = colorBuilder();
                indent = line.match(/^\s*/)[0];
                if (builder && opensBody(builder, line)) {
                    indent += INDENT;
                }
                quiet = true;
                replaceText(s, textarea.selectionEnd, '\n' + indent);
                quiet = false;
            }
        });
        ['keyup', 'keypress'].forEach(function (type) {
            textarea.addEventListener(type, function (e) {
                e.stopPropagation();
            });
        });

        actions = css(document.createElement('div'), {
            marginTop: '6px',
            flex: 'none'
        });
        actions.appendChild(button('Add  (Ctrl+Enter)', run)).title =
            'Make this sprite\'s blocks match the text: changed scripts are ' +
            'swapped, new ones added and deleted ones removed';
        actions.appendChild(button('Clear', function () {
            replaceText(0, textarea.value.length, '');
        }));
        status = css(document.createElement('div'), {
            marginTop: '6px',
            whiteSpace: 'pre-wrap',
            minHeight: '1em'
        });
        actions.appendChild(status);
        panel.appendChild(actions);

        // -- position and size

        // Fill: the full height of Snap!, right up against the left side of
        // the stage, as wide as its left edge has been dragged (320 at first)
        function dockArea() {
            var ide = currentIDE(),
                canvas = world.worldCanvas.getBoundingClientRect(),
                right, width;
            if (!ide || ide.isAppMode || !ide.stage || !ide.stage.isVisible) {
                return null;
            }
            right = canvas.left + ide.stage.left();
            width = Math.max(220, Math.min(geom.dockWidth || 320,
                right - canvas.left - 100));
            return {
                left: right - width,
                top: canvas.top,
                width: width,
                height: canvas.height
            };
        }

        function place() {
            var r = docked ? dockArea() : null;
            if (!r) {
                // keep the window on screen
                geom.width = Math.max(300, Math.min(geom.width,
                    window.innerWidth));
                geom.height = Math.max(200, Math.min(geom.height,
                    window.innerHeight));
                geom.left = Math.max(0, Math.min(geom.left,
                    window.innerWidth - geom.width));
                geom.top = Math.max(0, Math.min(geom.top,
                    window.innerHeight - 40));
                r = geom;
            }
            css(panel, {
                left: r.left + 'px',
                top: r.top + 'px',
                width: r.width + 'px',
                height: minimized ? 'auto' : r.height + 'px',
                borderRadius: docked ? '0' : '8px'
            });
            fillButton.textContent = docked ? 'Float' : 'Fill';
            bar.style.cursor = docked ? 'default' : 'move';
            // when filling, only the left edge can be dragged (to change
            // the width)
            handles.forEach(function (h) {
                h.style.display = minimized || (docked && h.edge !== 'w') ?
                        'none' : '';
            });
        }

        function remember() {
            saveSetting('text-snap-geom', JSON.stringify(geom));
        }

        // follows the mouse until it's let go
        function track(e, onMove) {
            var x = e.clientX, y = e.clientY, start = Object.assign({}, geom);
            function move(ev) {
                onMove(start, ev.clientX - x, ev.clientY - y);
                place();
            }
            function up() {
                document.removeEventListener('mousemove', move, true);
                document.removeEventListener('mouseup', up, true);
                remember();
            }
            document.addEventListener('mousemove', move, true);
            document.addEventListener('mouseup', up, true);
            e.preventDefault();
            e.stopPropagation();
        }

        // drag the window by its title bar
        bar.addEventListener('mousedown', function (e) {
            if (e.target.tagName === 'BUTTON' || docked) {return; }
            track(e, function (start, dx, dy) {
                geom.left = start.left + dx;
                geom.top = start.top + dy;
            });
        });

        // resize it by dragging any edge or corner
        [
            ['n', {top: '-4px', left: '8px', right: '8px', height: '8px'}],
            ['s', {bottom: '-4px', left: '8px', right: '8px', height: '8px'}],
            ['e', {right: '-4px', top: '8px', bottom: '8px', width: '8px'}],
            ['w', {left: '-4px', top: '8px', bottom: '8px', width: '8px'}],
            ['nw', {left: '-4px', top: '-4px', width: '14px', height: '14px'}],
            ['ne', {right: '-4px', top: '-4px', width: '14px', height: '14px'}],
            ['sw', {left: '-4px', bottom: '-4px', width: '14px', height: '14px'}],
            ['se', {right: '-4px', bottom: '-4px', width: '14px', height: '14px'}]
        ].forEach(function (spec) {
            var dir = spec[0],
                h = css(document.createElement('div'), Object.assign({
                    position: 'absolute',
                    zIndex: 3,
                    cursor: dir + '-resize'
                }, spec[1]));
            h.edge = dir;
            h.addEventListener('mousedown', function (e) {
                track(e, function (start, dx, dy) {
                    var w, ht;
                    if (dir.indexOf('e') > -1) {
                        geom.width = Math.max(300, start.width + dx);
                    }
                    if (dir.indexOf('s') > -1) {
                        geom.height = Math.max(200, start.height + dy);
                    }
                    if (docked) {
                        geom.dockWidth = (start.dockWidth || 320) - dx;
                        geom.dockWidth = (dockArea() || geom).width; // in range
                        return;
                    }
                    if (dir.indexOf('w') > -1) {
                        w = Math.max(300, start.width - dx);
                        geom.left = start.left + start.width - w;
                        geom.width = w;
                    }
                    if (dir.indexOf('n') > -1) {
                        ht = Math.max(200, start.height - dy);
                        geom.top = start.top + start.height - ht;
                        geom.height = ht;
                    }
                });
            });
            handles.push(h);
            panel.appendChild(h);
        });

        window.addEventListener('resize', place);
        // when filling the scripting area, follow it if Snap!'s layout
        // changes (e.g. the stage is made bigger or smaller)
        setInterval(function () {
            if (docked && panel.style.display !== 'none') {place(); }
        }, 500);

        // Snap! only hears the mouse being let go over its own canvas, so
        // while a block is being dragged, let the mouse pass through the
        // panel. Otherwise dropping a block on the panel leaves it stuck.
        document.addEventListener('mousemove', function () {
            var carrying = world.hand.children.length > 0;
            panel.style.pointerEvents = carrying ? 'none' : '';
        }, true);

        // puts text in the box without it counting as typing
        function showText(text) {
            var s = textarea.selectionStart, e = textarea.selectionEnd,
                top = textarea.scrollTop;
            if (textarea.value === text) {return; }
            textarea.value = text;
            textarea.setSelectionRange(Math.min(s, text.length),
                Math.min(e, text.length));
            textarea.scrollTop = top;
            hidePopup();
            recolor();
        }

        // Keeps the text in step with blocks changed by the mouse. If you've
        // typed since the last Add, your typing stays and new scripts are
        // added to the end.
        function syncFromBlocks() {
            var sprite = shownSprite, typed = drafts.has(sprite), change,
                before;
            if (world.hand.children.length) {return; } // still dragging
            change = pullFromBlocks(sprite, typed);
            if (!change.changed) {return; }
            if (!typed) {
                showText(linkedText(links.get(sprite)));
                return;
            }
            before = textarea.value.replace(/\s+$/, '');
            change.fresh.forEach(function (link) {
                before = before ? before + '\n\n' + link.raw : link.raw;
            });
            showText(before);
            drafts.set(sprite, before);
        }

        // Right-click a script > "edit as text": shows where it is in the
        // box and selects it
        editScript = function (top) {
            var link, at;
            panel.style.display = '';
            if (minimized) {
                minimized = false;
                editor.style.display = '';
                actions.style.display = '';
                place();
            }
            syncFromBlocks();
            link = (links.get(shownSprite) || []).find(function (l) {
                return l.top === top;
            });
            at = link ? textarea.value.indexOf(link.raw) : -1;
            if (at < 0) {
                setStatus('Click Add first, then try again.', true);
                return;
            }
            textarea.focus();
            textarea.setSelectionRange(at, at + link.raw.length);
            textarea.scrollTop = Math.max(0,
                textarea.value.slice(0, at).split('\n').length * 18 - 40);
            setStatus('Here\'s that script. Change it, then click Add.');
        };

        // Each sprite has its own text: all of its scripts. Switching
        // sprites (or projects, which come with new sprites) shows that
        // sprite's, so a new project starts empty.
        function showSprite(sprite) {
            shownSprite = sprite;
            title.textContent = 'Type blocks · ' + sprite.name;
            if (drafts.has(sprite)) {
                pullFromBlocks(sprite, true);
                showText(drafts.get(sprite));
            } else {
                pullFromBlocks(sprite, false);
                showText(linkedText(links.get(sprite)));
            }
            setStatus('');
        }

        setInterval(function () {
            var ide = currentIDE();
            if (!ide) {return; }
            if (ide.currentSprite !== shownSprite) {
                showSprite(ide.currentSprite);
            } else {
                syncFromBlocks();
            }
        }, 400);

        // Snap!'s own pop-ups and menus (like "Make a variable") are drawn
        // on its canvas, underneath this panel, so get out of the way while
        // one of them would be covered.
        setInterval(function () {
            var canvas = world.worldCanvas.getBoundingClientRect(),
                box = panel.getBoundingClientRect(),
                covered = world.children.some(function (m) {
                    var b;
                    if (!m.isVisible || !(m instanceof DialogBoxMorph ||
                            m instanceof MenuMorph)) {
                        return false;
                    }
                    b = m.fullBounds();
                    return canvas.left + b.left() < box.right &&
                        canvas.left + b.right() > box.left &&
                        canvas.top + b.top() < box.bottom &&
                        canvas.top + b.bottom() > box.top;
                });
            if (covered && document.activeElement === textarea) {
                textarea.blur(); // so typing goes to the pop-up
            }
            panel.style.visibility = covered ? 'hidden' : '';
        }, 150);

        document.body.appendChild(panel);
        place();
        showSprite(currentIDE().currentSprite);
    }

    window.TextSnap = {
        build: build,
        scriptText: scriptText,
        toggle: function () {
            panel.style.display = panel.style.display === 'none' ? '' : 'none';
        }
    };

    // adds "edit as text" to the right-click menu of scripts
    function addMenuItem() {
        var userMenu = BlockMorph.prototype.userMenu;
        BlockMorph.prototype.userMenu = function () {
            var menu = userMenu.apply(this, arguments),
                top = this.topBlock(),
                ide = currentIDE();
            if (menu && editScript && !this.isTemplate && ide &&
                    top.parent === ide.currentSprite.scripts) {
                menu.addLine();
                menu.addItem('edit as text', function () {
                    editScript(top);
                });
            }
            return menu;
        };
    }

    (function waitForSnap() {
        if (currentIDE() && currentIDE().currentSprite) {
            makePanel();
            addMenuItem();
        } else {
            setTimeout(waitForSnap, 500);
        }
    }());
}());
