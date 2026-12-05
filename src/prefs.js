// SPDX-FileCopyrightText: tuberry
// SPDX-License-Identifier: GPL-3.0-or-later

import * as UI from './ui.js';
import * as T from './util.js';
import {Key as K} from './const.js';

const {_} = UI;

class IBusTweakerPrefs extends UI.Page {
    static {
        T.enrol(this);
    }

    $buildWidgets() {
        return this.$lap(
            [new UI.Check(K.BTN), [_('_Hide page buttons')]],
            [new UI.Check(K.IPM), [_('_Autoswitch input mode'), _('Remember the input mode for each window')]],
            [new UI.Check(K.APP), [_('_Slug app search'), _('Also search for localized apps in Romanized acronyms')]],
            [new UI.Check(K.FGA), [_('_Fgcolor attribute'), _('Support for candidate styles such as comments')],
                new UI.Color(K.FGC, _('Custom foreground color'), false)],
            [new UI.Check(K.THM), [_('_Preset theme'), _('Compact mode applicable mimetic theme')],
                new UI.Drop(K.STL, [_('System'), _('Light'), _('Dark')])],
            [new UI.Check(K.FNT), [_('_Custom font')], new UI.Font(K.FNTS)],
            [new UI.Check(K.CLP), [_('C_lipboard history')], new UI.Help(({h, k}) => [h(_('Help')), [
                [_('input digits'), _('numeric keypad')],
                [_('copy entry'), k('backslash')],
                [_('delete entry'), k('Delete')],
                [_('delete all entries'), k('<shift>Delete')],
            ]]), new UI.Spin(K.CLPS, 4, 10, 1, '', _('Page size')), new UI.Keys(K.CKYS)]);
    }
}

export default class extends UI.Prefs { $klass = IBusTweakerPrefs; }
