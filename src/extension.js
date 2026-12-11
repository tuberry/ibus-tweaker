// SPDX-FileCopyrightText: tuberry
// SPDX-License-Identifier: GPL-3.0-or-later

import St from 'gi://St';
import IBus from 'gi://IBus';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Graphene from 'gi://Graphene';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as AppDisplay from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import * as LookingGlass from 'resource:///org/gnome/shell/ui/lookingGlass.js';

import * as T from './util.js';
import * as F from './fubar.js';
import {Key as K} from './const.js';

const {_} = F;
const {$, $_, $$, hub} = T;

const InputManager = Main.panel.statusArea.keyboard._inputSourceManager;
const IBusManager = InputManager._ibusManager;
const IBusPopup = IBusManager._candidatePopup;
const IBusArea = IBusPopup._candidateArea;

const PopupStyleClass = {
    styleClass: '',
    _candidateArea: {
        _candidateBoxes: (box => Array(16).fill(box))({
            styleClass: '',
            _indexLabel: {styleClass: ''},
            _candidateLabel: {styleClass: ''},
        }),
        _buttonBox: {styleClass: ''},
        _previousButton: {styleClass: ''},
        _nextButton: {styleClass: ''},
    },
    bin: {child: {styleClass: ''}},
    _preeditText: {styleClass: ''},
    _auxText: {styleClass: ''},
}[$_](it => syncStyleClass(it, IBusPopup, T.id, it));

const slugify = (txt, map) => [...txt].map(x => (y => y ? String.fromCodePoint(y) : x)(map[x.codePointAt(0)])).join('');
const charmap = () => T.fopen('resource:///org/gnome/shell/extensions/ibus-tweaker/alpha.txt').load_bytes(null)[0].get_data();

function syncStyleClass(target, source, revise = T.id, schema = PopupStyleClass) {
    return T.Y(f => (t, s, c) => Object.keys(c).forEach(k => typeof c[k] === 'object'
        ? t[k] && f(t[k], s[k], c[k]) : k === 'styleClass' && (t[k] = revise(s[k]))))(target, source, schema);
}

class InputMode extends F.Mortal {
    wm = new WeakMap();
    wr = new WeakRef(this);

    $bindSettings(set) {
        this.$set = set.tie(this, [[['mode', K.IPMS], x => new Map(Object.entries(x)), false]]);
    }

    $buildSources() {
        F.Source.tie(this,
            new F.Source.Handler(this, 'destroy', () => this.save(), global, 'shutdown', () => this.save(), // HACK: workaround for https://gitlab.gnome.org/GNOME/gnome-shell/-/work_items/2621
                global.display, 'notify::focus-window', GObject.ConnectFlags.AFTER, () => this.toggle(),
                Main.overview, 'hidden', 'shown', x => this.toggle(x._shown && '$overview')),
            new F.Source.Injector(ModalDialog.ModalDialog.prototype,
                'open', (a, f, xs) => { this.toggle('$modal-dialog'); return f.apply(a, xs); },
                'close', (a, f, xs) => { this.toggle(Main.lookingGlass?.isOpen && '$looking-glass'); return f.apply(a, xs); },
                Main.lookingGlass ?? LookingGlass.LookingGlass.prototype,
                'open', (a, f, xs) => { this.toggle('$looking-glass'); return f.apply(a, xs); },
                'close', (a, f, xs) => { this.toggle(); return f.apply(a, xs); }));
    }

    save() {
        this.$set.set(K.IPMS, Object.fromEntries(this.mode));
    }

    *enumerate(props) {
        if(props) for(let i = 0, p; p = props.get(i); i++) if(p.key.startsWith('InputMode')) yield p;
    }

    seek(props) {
        for(let p of this.enumerate(props)) {
            switch(p.propType) {
            case IBus.PropType.NORMAL: // ibus-libpinyin
            case IBus.PropType.TOGGLE: return (p.symbol ?? p.label).get_text(); // ibus-hangul
            case IBus.PropType.RADIO: if(p.state === IBus.PropState.CHECKED) return p.key.slice('InputMode.'.length); break; // ibus-anthy ibus-typing-booster
            case IBus.PropType.MENU: return this.seek(p.subProps); // ibus-anthy ibus-typing-booster
            }
        }
    }

    sync(props, mode) {
        for(let p of this.enumerate(props)) {
            switch(p.propType) {
            case IBus.PropType.NORMAL: break;
            case IBus.PropType.RADIO: if(T.xnor(p.key.slice('InputMode.'.length) === mode, p.state === IBus.PropState.CHECKED)) continue; // fall through
            case IBus.PropType.TOGGLE: p.state = p.state === IBus.PropState.CHECKED ? IBus.PropState.UNCHECKED : IBus.PropState.CHECKED; break;
            case IBus.PropType.MENU: return this.sync(p.subProps, mode);
            }
            IBusManager.activateProperty(p.key, p.state);
        }
    }

    toggle(dummy) {
        let {id, properties} = InputManager.currentSource,
            mode = this.seek(properties) ?? '',
            ref = this.wr.deref(),
            win = ref?.wmClass;
        if(win) {
            let value = [id, mode];
            this.wm.set(ref, value);
            this.mode.set(win, value);
        }
        ref = (this.wmClass = dummy) ? this : global.display.focusWindow;
        this.wr = new WeakRef(ref || this);
        if(!(win = ref?.wmClass)) return;
        if(!this.wm.has(ref)) { // this.wm.set(ref, this.mode.getOrInsert(win, [id, mode])); // NOTE: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Map/getOrInsert
            if(!this.mode.has(win)) this.mode.set(win, [id, mode]);
            this.wm.set(ref, this.mode.get(win));
        }
        let [i, m] = this.wmClass ? this.mode.get(win) : this.wm.get(ref);
        if(i === id && m !== mode) this.sync(properties, m);
    }
}

class FgAttribute extends F.Mortal {
    $bindSettings(set) {
        this.$set = set.tie(this, [[K.FGC, x => F.Setting.pigment(x)[hub](T.nop)?.to_string()]]);
    }

    $buildSources() {
        this.$src = F.Source.tie(this, new F.Source.Injector(
            IBusArea, 'setCandidates', (...xs) => this.setCandidates(...xs),
            IBus.LookupTable.prototype, 'is_cursor_visible', (a, f, xs) => [f.apply(a, xs), a]));
    }

    setCandidates(a, f, xs) {
        let [cursor, table] = xs.at(-1);
        f.apply(a, xs.with(-1, cursor));
        let pos = table.get_cursor_pos();
        let start = pos - (pos % table.get_page_size());
        for(let n = xs[1].length, i = 0; i < n; i++) {
            let box = IBusArea._candidateBoxes[i];
            this.sync(table.get_label(i), box._indexLabel);
            this.sync(table.get_candidate(start + i), box._candidateLabel);
        }
    }

    sync(text, label) {
        let attrs = text?.get_attributes();
        if(!attrs) return;
        let mark = '';
        let utf8 = Iterator.from(text.get_text()); // String.slice - UTF-16 & IBus.Text - g_utf8_strlen, so iter codepoints here
        for(let cursor = 0, i = 0, attr; attr = attrs.get(i); i++) {
            let start = attr.get_start_index();
            if(attr.get_attr_type() !== IBus.AttrType.FOREGROUND || start < cursor) continue;
            let end = attr.get_end_index(),
                color = this[K.FGC] || `#${attr.get_value().toString(16).padStart(6, '0')}`,
                skip = T.esc(utf8.take(start - cursor).toArray().join('')), // NOTE: https://github.com/tc39/proposal-iterator-join
                span = T.esc(utf8.take((cursor = end) - start).toArray().join(''));
            mark += `${skip}<span fgcolor="${color}">${span}</span>`;
        }
        if(mark) F.marks(label, mark + T.esc(utf8.toArray().join('')));
    }
}

class FontSetting extends F.Mortal {
    $bindSettings(set) {
        let {style} = IBusPopup;
        this.$set = set.tie(this, [[K.FNTS, null, x => this.$src.font.summon(x)]]);
        this.$src = F.Source.tie(this, {font: new F.Source(() => this.$setup(), () => IBusPopup.set_style(style))});
    }

    $setup() {
        let font = Pango.FontDescription.from_string(this[K.FNTS]);
        let weight = T.essay(() => font.get_weight(), e => parseInt(e.message)); // HACK: workaround for Pango.Weight enumeration exception (eg: 290)
        IBusPopup.set_style(`font-weight: ${weight};
font-family: "${font.get_family()}";
font-style: ${Object.keys(Pango.Style)[font.get_style()].toLowerCase()};
font-size: ${font.get_size() / Pango.SCALE}${font.get_size_is_absolute() ? 'px' : 'pt'};`);
    }
}

class PageButton extends F.Mortal { // HACK: workaround for css without `display: none` support
    $buildSources() {
        IBusArea._buttonBox.hide();
        F.Source.tie(this, new F.Source.Injector(IBusArea._buttonBox, 'show', T.nop, 'hide', T.nop));
    }
}

class PresetTheme extends F.Mortal {
    static Style = {SYSTEM: 0, LIGHT: 1, DARK: 2};

    aligned = new WeakSet();

    $bindSettings(set) {
        this.$setIF = new F.Setting('org.gnome.desktop.interface').tie(this,
            [[['scheme', 'color-scheme'], x => x === 'prefer-dark', () => this.$update()]]);
        this.$set = set.tie(this, [K.STL], null, () => this.$update());
    }

    $buildSources() {
        F.Source.tie(this, new F.Source.Injector(IBusPopup, 'get_theme_node', (...xs) => this.$align(...xs)),
            new F.Source(() => syncStyleClass(IBusPopup, PopupStyleClass, x => x.replace(/candidate/g, 'ibus-tweaker-candidate')),
                () => syncStyleClass(IBusPopup[$$].remove_style_class_name(this.dark && [['night']]), PopupStyleClass)));
        this.$update();
    }

    $update() {
        let dark = this[K.STL] === PresetTheme.Style.SYSTEM ? this.scheme : this[K.STL] === PresetTheme.Style.DARK;
        if(this.dark === dark) return;
        if((this.dark = dark)) IBusPopup.add_style_class_name('night');
        else IBusPopup.remove_style_class_name('night');
    }

    $align(a, f, xs) {
        let ret = f.apply(a, xs);
        if(!this.aligned.has(ret)) {
            this.aligned.add(ret);
            T.inject(ret, 'get_length', (o, k) => (...ys) => {
                if(ys[0] === '-arrow-border-radius') {
                    let {x} = IBusArea._candidateBoxes[0]._candidateLabel.apply_relative_transform_to_point(IBusPopup, Graphene.point3d_zero());
                    if(Number.isFinite(x)) return x / 2;
                }
                return k.apply(o, ys);
            });
        }
        return ret;
    }
}

class ClipPopup extends BoxPointer.BoxPointer {
    static {
        T.enrol(this);
    }

    constructor(page, hooks) {
        super(St.Side.TOP)[$].set({visible: false, reactive: true}).$buildWidgets(page, hooks);
        Main.layoutManager.addChrome(this);
        global.focusManager.add_group(this);
        global.stage.set_key_focus(this);
    }

    $buildWidgets(page, hooks) {
        let box = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL})[$_](it => this.bin.set_child(it));
        let hbox = new St.BoxLayout()[$_](it => box.add_child(it));
        [this._preeditText, this._auxText] = [true, false].map(x => new St.Label({visible: true, xExpand: x, opacity: x ? 255 : 160})[$_](it => hbox.add_child(it)));
        this._candidateArea = new IBusArea.constructor()[$$].connect(hooks)[$_](it => box.add_child(it));
        syncStyleClass(this[$].set_style(`max-width: ${ClipHistory.WIDTH / 2}em; ${IBusPopup.style ?? ''}`), IBusPopup);
        if(page) this._candidateArea._buttonBox[$].hide().set({show: T.nop, hide: T.nop});
        else this._candidateArea.setOrientation(IBus.Orientation.VERTICAL);
    }

    setPreedit(text, count) {
        this._preeditText.set_text(`📋: ${text}`);
        this._auxText.set_text(count ? _('%dC').format(count) : null);
    }

    summon(cursor) {
        this._candidateArea.visible = true;
        this[$].setPosition(cursor, 0)[$].open(BoxPointer.PopupAnimation.NONE)
            .get_parent().set_child_above_sibling(this, null);
        Main.pushModal(this, {actionMode: Shell.ActionMode.POPUP});
    }
}

class ClipHistory extends F.Mortal {
    static DB = [];
    static WIDTH = 50; // max width
    static Indices = '1234567890';

    static shrink(text, limit = this.WIDTH) {
        let ret = [];
        for(let {segment: x} of new Intl.Segmenter().segment(text)) {
            if(ret.length >= limit) {
                ret.push('\u{2026}'); break;
            } else if(/\n|\r/.test(x)) {
                if(ret.at(-1) !== '\u{240d}') ret.push('\u{240d}');
            } else if(/\s/.test(x)) {
                switch(ret.at(-1)) {
                case ' ': ret[ret.length - 1] = '\u{2420}'; break;
                case '\u{2420}': break;
                default: ret.push(' ');
                }
            } else {
                ret.push(x);
            }
        }
        return ret.join('');
    }

    $bindSettings(set) {
        this.$set = set.tie(this, [K.CLPS, K.BTN]);
    }

    $buildSources() {
        let kbd = new F.Source.Keyboard(),
            box = new F.Source(() => new ClipPopup(this[K.BTN], [
                ['cursor-up', () => this.navigate(-1)],
                ['cursor-down', () => this.navigate(1)],
                ['next-page', () => this.navigate(this[K.CLPS])],
                ['previous-page', () => this.navigate(-this[K.CLPS])],
                ['candidate-clicked', (_a, x) => this.commit(this.addr + x)],
            ])[$$].add_action([new Clutter.ClickGesture()[$].connect('recognize', () => this.$src.box.dispel()),
                new Clutter.KeyController()[$].connect('key-press', (...xs) => this.$onKeyPress(...xs))]), false),
            key = new F.Source.Keys(this.$set.hub, K.CKYS, () => this.summon()),
            csr = new Clutter.Actor({opacity: 0, x: 1, y: 1})[$_](it => Main.uiGroup.add_child(it)), // HACK: workaround for the cursor jumping
            put = new F.Source(x => new F.Source.Timer(() => kbd.commit(x, this.focused), 30), false),
            dog = new F.Source.Handler(global.display.get_selection(), 'owner-changed', (...xs) => this.$onClipboardChange(...xs));
        this.$src = F.Source.tie(this, {csr, box, put, kbd}, key, dog);
    }

    $onClipboardChange(_s, type, src) {
        if(type !== St.ClipboardType.CLIPBOARD || !src) return;
        F.paste().then(text => {
            let {db} = this;
            let index = db.findIndex(x => x.text === text);
            if(index < 0) {
                db.unshift(new Proxy({text}, {
                    get(t, k, r) {
                        switch(k) {
                        case 'glyphs': return (t[k] ??= T.glyphs(text));
                        case 'search': return (t[k] ??= (x => x === text ? '' : x)(slugify(text, charmap()))) || text;
                        case 'shrink': return (t[k] ??= (x => x === text ? '' : x)(ClipHistory.shrink(text))) || text;
                        default: return Reflect.get(t, k, r);
                        }
                    },
                }));
                while(db.length > 50) db.pop();
            } else if(index > 0) {
                db.unshift(...db.splice(index, 1));
            }
        });
    }

    $onKeyPress(actor) {
        let [, key] = actor.get_key();
        if(key >= Clutter.KEY_exclam && key <= Clutter.KEY_asciitilde) {
            if(key === Clutter.KEY_backslash) this.commit(this.pos, true);
            else if(key >= Clutter.KEY_0 && key <= Clutter.KEY_9) this.select(String.fromCodePoint(key));
            else this.updatePreedit(this.preedit + String.fromCodePoint(key).toLocaleLowerCase());
        } else if(key >= Clutter.KEY_KP_0 && key <= Clutter.KEY_KP_9) {
            this.updatePreedit(this.preedit + (key - Clutter.KEY_KP_0));
        } else {
            switch(key) {
            case Clutter.KEY_space:
            case Clutter.KEY_Return:
            case Clutter.KEY_KP_Enter:
            case Clutter.KEY_ISO_Enter: this.commit(this.pos); break;
            case Clutter.KEY_backslash: this.commit(this.pos, true); break;
            case Clutter.KEY_Left:
            case Clutter.KEY_Page_Up:   this.navigate(-this[K.CLPS]); break;
            case Clutter.KEY_Right:
            case Clutter.KEY_Page_Down: this.navigate(this[K.CLPS]); break;
            case Clutter.KEY_Up:        this.navigate(-1); break;
            case Clutter.KEY_Down:      this.navigate(1); break;
            case Clutter.KEY_Delete:    this.delete(F.held(actor, Clutter.ModifierType.SHIFT_MASK)); break;
            case Clutter.KEY_BackSpace: this.updatePreedit(this.preedit.slice(0, -1)); break;
            case Clutter.KEY_Shift_L: break;
            default: this.$src.box.dispel(); break;
            }
        }
        return Clutter.EVENT_STOP;
    }

    summon() {
        if(this.$src.box.active) return;
        this.focused = F.Source.Keyboard.focused;
        this.$src.box.summon();
        this.updatePreedit('');
        let {origin: {x, y}, size: {width, height}} = IBusPopup._dummyCursor.get_transformed_extents();
        if(!this.focused) [x, y, width, height] = F.cursor();
        this.$src.box.hub.summon(this.$src.csr[$].set_position(x, y)[$].set_size(width, height));
    }

    navigate(offset) {
        let pos = this.pos + offset;
        if(pos >= 0 && pos < this.table.length) {
            this.updatePos(pos);
        } else if(pos >= this.table.length) {
            let target = (this.page + 1) * this[K.CLPS];
            if(this.table.length > target) this.updatePos(target);
        }
    }

    updatePos(pos) {
        this.set({pos, page: Math.floor(pos / this[K.CLPS])})[$]
            .addr(this.page * this[K.CLPS])[$].size(Math.min(this[K.CLPS], this.table.length - this.addr));
        let indices = this.size ? ClipHistory.Indices.slice(0, this.size) : ['\u{2205}'];
        let candidates = this.size ? this.table.slice(this.addr, this.addr + this.size).map(x => x.shrink) : [_('Empty history.')];
        this.$src.box.hub[$].setPreedit(this.preedit, this.table[this.pos]?.glyphs)
            ._candidateArea[$].setCandidates(indices, candidates, this.pos % this[K.CLPS], this.size)
            .updateButtons(false, this.page, Math.ceil(this.table.length / this[K.CLPS]));
    }

    commit(index, copy) {
        this.$src.box.dispel();
        let text = this.table[index]?.text;
        if(!text) return;
        if(copy) F.copy(text);
        else this.$src.put.revive(text);
    }

    get db() { return ClipHistory.DB; }

    delete(all) {
        if(all) {
            this.table.splice(0);
            this.db.splice(0);
            this.updatePos(0);
        } else {
            let [frag] = this.table.splice(this.pos, 1);
            this.db.splice(this.db.indexOf(frag), 1);
            this.updatePos(this.pos >= this.table.length ? Math.max(this.table.length - 1, 0) : this.pos);
        }
    }

    select(key) {
        let nth = ClipHistory.Indices.indexOf(key);
        if(nth < 0 || nth >= this.size) this.$src.box.dispel();
        else this.commit(this.addr + nth);
    }

    updatePreedit(preedit) {
        this.set({preedit})[$].table(preedit ? this.db.reduce((p, x) => {
            let seek = T.search(preedit, x.search);
            return seek ? p[$].push([seek, x]) : p;
        }, []).sort(([[a, m]], [[b, n]]) => m - n || a - b).map(x => x[1]) : [...this.db]).updatePos(0);
    }
}

class SlugSearch extends F.Mortal {
    static words = (xs, m) => xs.flatMap(x => x && /[^\p{ASCII}]/u.test(x) ? [slugify(x, m)] : []);

    static * apps() {
        let appDisplay = Main.overview._overview._controls._appDisplay;
        yield* Object.values(appDisplay._appFavorites.getFavoriteMap());
        for(let item of appDisplay.getAllItems()) item.view ? yield* item.view.getAllItems().values().map(x => x.app) : yield item.app;
    }

    $buildSources() {
        let idle = new F.Source.Idle(() => this.$update()), // HACK: debounce for https://gitlab.gnome.org/GNOME/gnome-shell/-/work_items/9581
            load = new F.Source.Handler(this, Main.overview._overview._controls._appDisplay, 'view-loaded', () => idle.revive()),
            seek = new F.Source.Injector(AppDisplay.AppSearchProvider.prototype, 'getInitialResultSet', (...xs) => this.search(...xs));
        F.Source.tie(this, idle, load, seek);
    }

    $buildWidgets(host) {
        let map = charmap();
        this.$update(map);
        this.acts = Array.from(host._systemActions._actions, ([k, {available: a, keywords: ks}]) => a ? [[k, SlugSearch.words(ks, map)]] : []).flat();
    }

    $update(map = charmap()) {
        let split = new Intl.Segmenter(undefined, {granularity: 'word'}); // HACK: workaround for false negative isWordLike in CJK, https://bugzilla.mozilla.org/show_bug.cgi?id=1891736
        let token = x => Array.from(split.segment(x), ({isWordLike: w, segment: s}) => w || /[\p{L}\p{N}_]/u.test(s) ? [slugify(s, map)] : []).flat();
        this.apps = SlugSearch.apps().reduce((p, {appInfo: info}) => {
            let name = ['Name', 'GenericName', 'X-GNOME-FullName'].map(x => token(info.get_locale_string(x) ?? ''))[$]
                .push(SlugSearch.words(info.get_locale_string('Keywords')?.split(';') ?? [], map));
            if(name.some(x => x.length)) name[0][0] ??= info.get_string('Name').toLowerCase(), p.push([info.get_id(), name]);
            return p;
        }, []);
    }

    async search(host, func, args) {
        let ret = await func.apply(host, args);
        if(!this.acts) this.$buildWidgets(host);
        let neo = this.match([this.apps, this.acts], args[0]);
        return neo.length ? ret.length ? [...new Set([...neo, ...ret])] : neo : ret;
    }

    index(term, list) {
        for(let n = list.length, i = 0; i < n; i++) {
            for(let rest = term, j = i; j < n; j++) {
                let word = list[j];
                let k = word.indexOf(rest);
                if(j === i ? k >= 0 : k === 0) return i + k;
                if(rest.startsWith(word)) { rest = rest.slice(word.length); continue; } else { break; }
            }
        }
    }

    match(items, terms) {
        terms = terms.map(x => x.toLowerCase());
        let i, j, k, usage = Shell.AppUsage.get_default();
        return items.flatMap(xs => xs.reduce((p, [id, ws]) => {
            i = Infinity;
            if(terms.every(t => ws.findIndex(w => (k = this.index(t, w)) >= 0)[$_](
                it => { if(it < i) i = it, j = k; }) >= 0)) (p[i] ??= []).push([id, j]);
            return p;
        }, []).reduce((p, x) => (x && x.sort(([a, m], [b, n]) => usage.compare(a, b) || m - n).forEach(([y]) => p.push(y)), p), []));
    }
}

class IBusTweaker extends F.Mortal {
    $bindSettings(gset) {
        let tweaks = [
            [K.IPM, InputMode],
            [K.APP, SlugSearch],
            [K.BTN, PageButton],
            [K.CLP, ClipHistory],
            [K.FNT, FontSetting],
            [K.FGA, FgAttribute],
            [K.THM, PresetTheme],
        ];
        this.$set = new F.Setting(gset).tie(this, tweaks.map(([k]) => [k, null, x => this.$src[k].toggle(x)]));
        this.$src = F.Source.tie(this, Object.fromEntries(tweaks.map(([k, v]) => [k, new F.Source(() => new v(this.$set), this[k])])),
            new F.Source.Injector(IBusPopup, '_updateVisibility', // HACK: workaround for https://gitlab.gnome.org/GNOME/gnome-shell/-/merge_requests/4264
                (a, f, xs) => { f.apply(a, xs); if(a.visible) a.get_parent().set_child_above_sibling(a, null); }));
    }
}

export default class extends F.Extension { $klass = IBusTweaker; }
