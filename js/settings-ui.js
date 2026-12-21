/**
 * Settings screen: адрес аддона Home Assistant, MQTT и часы. Persisted to localStorage; app.js calls
 * getEffectiveConfig() at startup (and again after a save) to merge stored overrides onto
 * the hardcoded defaults, so an empty field just falls back rather than blanking a setting.
 *
 * Плейлисты на телевизоре больше не правятся: они настраиваются в аддоне (ha-addon/epg_builder),
 * телевизор получает их при регистрации (js/addon-client.js) и только выбирает. Поля MQTT можно
 * оставить пустыми — тогда адрес брокера и логин берутся из ответа аддона.
 *
 * Язык интерфейса — переключатель вверху (js/i18n.js); после смены app.js перезапускает приложение.
 *
 * Внизу — справка «что это за телевизор»: его tv_id и топики MQTT (app.js передаёт getInfo в init).
 *
 * Fields are plain <input> elements. Up/Down only highlight a field; OK puts real DOM focus
 * into it, which is what brings up Samsung's system keyboard (confirmed on the TV: focusing
 * an input opens it). OK / RETURN / IME "Done" while editing just blur the field again —
 * see isEditing()/stopEditing() and their routing in app.js.
 */
const SettingsUI = (() => {
    const STORAGE_KEY = 'tizeniptv.settings.v1';

    // Подписи — на языке интерфейса, поэтому список собирается при каждом открытии (build)
    function fields() {
        return [
            // Переключатели ◄► — без экранной клавиатуры
            { key: 'language', label: I18n.t('settings.language'), type: 'choice', section: I18n.t('settings.sectionLanguage'), options: languageOptions() },
            // свой плейлист — без HA (js/own-playlist.js); на LG — ещё и с телефона по QR (js/phone-setup-ui.js)
            onPhoneSetup && typeof PhoneSetupUI !== 'undefined' && PhoneSetupUI.available()
                ? { key: 'ownPhone', label: I18n.t('settings.ownPhone'), type: 'button', section: I18n.t('settings.sectionOwn'), onClick: () => onPhoneSetup() }
                : null,
            { key: 'ownType', label: I18n.t('settings.ownType'), type: 'choice', options: [
                { value: '', label: I18n.t('settings.ownOff') }, { value: 'm3u', label: 'M3U' },
                { value: 'xtream', label: 'Xtream Codes' }
            ] },
            { key: 'ownName', label: I18n.t('settings.ownName') },
            { key: 'ownUrl', label: I18n.t('settings.ownUrl') },
            { key: 'ownUser', label: I18n.t('settings.ownUser') },
            { key: 'ownPass', label: I18n.t('settings.ownPass') },
            { key: 'ownEpg', label: I18n.t('settings.ownEpg') },
            { key: 'ownGroups', label: I18n.t('settings.ownGroups') },
            // ondertitels (js/subtitles.js): taal, automatisch, OpenSubtitles-sleutel/account
            { key: 'subLang', label: I18n.t('settings.subLang'), section: I18n.t('settings.sectionSubs') },
            { key: 'subAuto', label: I18n.t('settings.subAuto'), type: 'choice', options: [
                { value: 'auto', label: I18n.t('settings.subAutoOn') }, { value: 'off', label: I18n.t('settings.subAutoOff') }
            ] },
            { key: 'osKey', label: I18n.t('settings.osKey') },
            { key: 'osUser', label: I18n.t('settings.osUser') },
            { key: 'osPass', label: I18n.t('settings.osPass') },
            // Trakt (js/trakt.js): koppelen met een code op het scherm; de Client ID-regel alleen zonder ingebouwde ID
            onTrakt && typeof TraktSync !== 'undefined'
                ? { key: 'traktLink', type: 'button', section: I18n.t('settings.sectionTrakt'), onClick: () => onTrakt(),
                    label: I18n.t('settings.traktLink', { status: TraktSync.linked()
                        ? I18n.t('trakt.statusLinked', { user: TraktSync.status().user || 'Trakt' }) : I18n.t('trakt.statusOff') }) }
                : null,
            onTrakt && typeof window !== 'undefined' && !window.ULTIMATEIPTV_TRAKT_ID
                ? { key: 'traktClientId', label: I18n.t('settings.traktClientId') }
                : null,
            { key: 'addonUrl', label: I18n.t('settings.addonUrl'), section: I18n.t('settings.sectionPlaylists') },
            { key: 'mqttHost', label: I18n.t('settings.mqttHost'), section: 'Home Assistant (MQTT)' },
            { key: 'mqttPort', label: 'MQTT port (WebSocket)' },
            { key: 'mqttUsername', label: 'MQTT username' },
            { key: 'mqttPassword', label: 'MQTT password' },
            // beginscherm: hoofdmenu (Live TV · Films · Series) of meteen de laatste zender
            { key: 'startScreen', label: I18n.t('settings.startScreen'), type: 'choice', section: I18n.t('settings.sectionStart'), options: [
                { value: 'menu', label: I18n.t('settings.startMenu') }, { value: 'last', label: I18n.t('settings.startLast') }
            ] },
            { key: 'clockPosition', label: I18n.t('settings.clockPosition'), type: 'choice', section: I18n.t('settings.sectionClock'), options: [
                { value: 'right', label: I18n.t('settings.clockRight') }, { value: 'left', label: I18n.t('settings.clockLeft') },
                { value: 'off', label: I18n.t('settings.clockOff') }
            ] },
            { key: 'timeOffset', label: I18n.t('settings.timeOffset'), type: 'choice', options: offsetOptions() }
        ].filter(Boolean).map((f, i, all) => {
            // заголовок «Свой плейлист» — над первой строкой раздела (кнопки телефона может не быть)
            if (f.key === 'ownType' && !all.some(x => x.key === 'ownPhone')) f.section = I18n.t('settings.sectionOwn');
            return f;
        });
    }
    let FIELDS = [];

    const CHOICE_DEFAULTS = { language: 'auto', startScreen: 'menu', clockPosition: 'right', timeOffset: '0', ownType: '', subAuto: 'auto' };

    function offsetOptions() {
        const list = [];
        for (let h = -12; h <= 14; h++) {
            list.push({ value: String(h), label: h === 0 ? I18n.t('settings.offsetNone') : I18n.t('settings.offsetHours', { h: (h > 0 ? '+' : '−') + Math.abs(h) }) });
        }
        return list;
    }

    /** «Как у телевизора (English)», затем языки — каждый своим названием. */
    function languageOptions() {
        return [{ value: 'auto', label: I18n.t('settings.languageAuto', { name: I18n.languageName(I18n.systemLanguage()) }) }]
            .concat(I18n.languages().map(l => ({ value: l.code, label: l.name })));
    }

    let container = null;
    let onSave = () => {};
    let onAbout = null;
    let getInfo = () => [];
    let onPhoneSetup = null;
    let onTrakt = null;
    let inputs = {};       // key -> <input> или, для переключателей, <div class="settings-choice">
    let choiceValues = {}; // key -> текущее значение переключателя
    let focusables = [];   // поля и кнопки в порядке на экране
    let focusIndex = 0;

    function loadStored() {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; }
        catch (e) { return {}; }
    }

    function saveStored(values) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
    }

    /**
     * Merges stored overrides onto hardcoded defaults. Call at startup and again after a
     * save; `defaults` is CONFIG_DEFAULTS from app.js so this module doesn't need to know
     * the fallback values itself. mqtt — только заполненные поля: остальное app.js берёт из аддона.
     */
    function getEffectiveConfig(defaults) {
        const stored = loadStored();
        const mqtt = {};
        if (stored.mqttHost) mqtt.host = stored.mqttHost;
        if (stored.mqttPort) mqtt.port = parseInt(stored.mqttPort, 10);
        if (stored.mqttUsername) mqtt.username = stored.mqttUsername;
        if (stored.mqttPassword) mqtt.password = stored.mqttPassword;
        return {
            language: stored.language || CHOICE_DEFAULTS.language,
            startScreen: stored.startScreen || CHOICE_DEFAULTS.startScreen,
            addonUrl: stored.addonUrl || defaults.addonUrl,
            own: {
                type: stored.ownType || '', name: stored.ownName || '', url: stored.ownUrl || '',
                user: stored.ownUser || '', pass: stored.ownPass || '', epg: stored.ownEpg || '', groups: stored.ownGroups || ''
            },
            mqtt,
            clock: {
                position: stored.clockPosition || CHOICE_DEFAULTS.clockPosition,
                offsetHours: parseInt(stored.timeOffset || CHOICE_DEFAULTS.timeOffset, 10) || 0
            }
        };
    }

    /** opts: onSave(values, sourcesChanged, error), getInfo() → [[подпись, значение]] для справки. */
    function init(el, opts = {}) {
        container = el;
        onSave = opts.onSave || onSave;
        onAbout = opts.onAbout || null;
        getInfo = opts.getInfo || getInfo;
        onPhoneSetup = opts.onPhoneSetup || null;
        onTrakt = opts.onTrakt || null;
    }

    function section(text) {
        const el = document.createElement('div');
        el.className = 'settings-section';
        el.textContent = text;
        container.appendChild(el);
    }

    function addRow(labelText, input) {
        const row = document.createElement('div');
        row.className = 'settings-row';
        const label = document.createElement('label');
        label.textContent = labelText;
        row.appendChild(label);
        row.appendChild(input);
        container.appendChild(row);
        focusables.push(input);
        return row;
    }

    function button(text, onClick) {
        const btn = document.createElement('div');
        btn.className = 'settings-btn';
        btn.textContent = text;
        btn.addEventListener('click', onClick);
        return btn;
    }

    function build() {
        container.innerHTML = '';
        inputs = {};
        focusables = [];
        FIELDS = fields();

        FIELDS.forEach(f => {
            if (f.section) section(f.section);
            let input;
            if (f.type === 'button') {
                input = button(f.label, f.onClick);
                input.classList.add('settings-btn-inline');
                addRow('', input);
                inputs[f.key] = input;
                return;
            }
            if (f.type === 'choice') {
                input = document.createElement('div');
                input.className = 'settings-choice';
            } else {
                input = document.createElement('input');
                input.type = f.key === 'mqttPassword' || f.key === 'ownPass' || f.key === 'osPass' ? 'password' : 'text';
                input.className = 'settings-input';
            }
            addRow(f.label, input);
            inputs[f.key] = input;
        });

        const actions = document.createElement('div');
        actions.className = 'settings-actions';
        const saveBtn = button(I18n.t('settings.save'), doSave);
        const cancelBtn = button(I18n.t('settings.cancel'), close);
        actions.appendChild(saveBtn);
        actions.appendChild(cancelBtn);
        focusables.push(saveBtn, cancelBtn);
        // «О программе»: версия, лицензия, QR «Поддержать проект» (js/about-ui.js)
        if (onAbout) {
            const aboutBtn = button(I18n.t('settings.about'), () => onAbout());
            actions.appendChild(aboutBtn);
            focusables.push(aboutBtn);
        }
        container.appendChild(actions);

        // справка — без фокуса, просто текст под кнопками
        const info = getInfo();
        if (info.length) {
            section(I18n.t('settings.thisTv'));
            info.forEach(([label, value]) => {
                const row = document.createElement('div');
                row.className = 'settings-info';
                const l = document.createElement('span');
                l.className = 'settings-info-label';
                l.textContent = label;
                const v = document.createElement('span');
                v.className = 'settings-info-value';
                v.textContent = value;
                row.appendChild(l);
                row.appendChild(v);
                container.appendChild(row);
            });
        }
    }

    function populate(defaults) {
        const stored = loadStored();
        build();
        inputs.addonUrl.value = stored.addonUrl || defaults.addonUrl || '';
        inputs.mqttHost.value = stored.mqttHost || '';
        inputs.mqttPort.value = stored.mqttPort || '';
        inputs.mqttUsername.value = stored.mqttUsername || '';
        inputs.mqttPassword.value = stored.mqttPassword || '';
        ['ownName', 'ownUrl', 'ownUser', 'ownPass', 'ownEpg', 'ownGroups', 'osKey', 'osUser', 'osPass'].forEach(k => { inputs[k].value = stored[k] || ''; });
        inputs.subLang.value = stored.subLang || 'nl';
        FIELDS.filter(f => f.type === 'choice').forEach(f => {
            choiceValues[f.key] = stored[f.key] != null ? stored[f.key] : CHOICE_DEFAULTS[f.key];
            renderChoice(f);
        });
    }

    function renderChoice(f) {
        const opt = f.options.find(o => o.value === choiceValues[f.key]) || f.options[0];
        inputs[f.key].textContent = '◄  ' + opt.label + '  ►';
    }

    /** ◄► на переключателе. Возвращает true, если нажатие обработано (фокус на переключателе). */
    function changeValue(delta) {
        const f = FIELDS.find(field => inputs[field.key] === focusables[focusIndex]);
        if (!f || f.type !== 'choice') return false;
        const idx = f.options.findIndex(o => o.value === choiceValues[f.key]);
        const next = Math.max(0, Math.min(idx + delta, f.options.length - 1));
        choiceValues[f.key] = f.options[next].value;
        renderChoice(f);
        return true;
    }

    function doSave() {
        const values = {
            addonUrl: inputs.addonUrl.value.trim(),
            mqttHost: inputs.mqttHost.value.trim(),
            mqttPort: inputs.mqttPort.value.trim(),
            mqttUsername: inputs.mqttUsername.value.trim(),
            mqttPassword: inputs.mqttPassword.value,
            ownType: choiceValues.ownType || '',
            ownName: inputs.ownName.value.trim(),
            ownUrl: inputs.ownUrl.value.trim(),
            ownUser: inputs.ownUser.value.trim(),
            ownPass: inputs.ownPass.value,
            ownEpg: inputs.ownEpg.value.trim(),
            ownGroups: inputs.ownGroups.value.trim(),
            subLang: inputs.subLang.value.trim().toLowerCase() || 'nl',
            subAuto: choiceValues.subAuto || 'auto',
            osKey: inputs.osKey.value.trim(),
            osUser: inputs.osUser.value.trim(),
            osPass: inputs.osPass.value,
            language: choiceValues.language,
            clockPosition: choiceValues.clockPosition,
            timeOffset: choiceValues.timeOffset
        };
        const prev = loadStored();
        // перезагружать плейлисты/MQTT нужно, только если менялись их адреса
        const sourcesChanged = ['addonUrl', 'mqttHost', 'mqttPort', 'mqttUsername', 'mqttPassword',
            'ownType', 'ownName', 'ownUrl', 'ownUser', 'ownPass', 'ownEpg', 'ownGroups']
            .some(k => (prev[k] || '') !== (values[k] || ''));

        // Проверяем, что запись реально легла в localStorage (читаем обратно): на TV логов нет,
        // и без этого «сохранил, а ничего не поменялось» не отличить от ошибки хранилища.
        let error = null;
        try {
            saveStored(values);
            if (JSON.stringify(loadStored()) !== JSON.stringify(values)) error = I18n.t('settings.notWritten');
        } catch (e) {
            error = e && e.message ? e.message : String(e);
        }
        close();
        onSave(values, sourcesChanged, error);
    }

    /** Если в поле открыта клавиатура — закрыть её (снять фокус с поля). */
    function stopEditing() {
        const active = document.activeElement;
        if (active && container.contains(active) && typeof active.blur === 'function') active.blur();
    }

    /** Идёт ли сейчас ввод текста в поле (фокус в <input> настроек, клавиатура на экране). */
    function isEditing() {
        const active = document.activeElement;
        return !!active && active.tagName === 'INPUT' && !!container && container.contains(active);
    }

    /**
     * Стрелки только ПОДСВЕЧИВАЮТ поле, но не ставят в него фокус: на Samsung системная клавиатура
     * всплывает от фокуса поля, и раньше она выскакивала на каждом шаге ▲▼. Хуже того, у кнопок
     * «Сохранить/Отмена» (div) своего фокуса нет — фокус оставался в последнем поле с открытой
     * клавиатурой, и OK на «Сохранить» забирала клавиатура, а не приложение (настройки не сохранялись).
     */
    function setFocus(idx) {
        if (!focusables.length) return;
        stopEditing();
        focusIndex = Math.max(0, Math.min(idx, focusables.length - 1));
        focusables.forEach(f => f.classList.remove('focused'));
        const el = focusables[focusIndex];
        el.classList.add('focused');
        // на последней кнопке докручиваем до конца — там справка о телевизоре
        if (focusIndex === focusables.length - 1) container.scrollTop = container.scrollHeight;
        else el.scrollIntoView({ block: 'nearest' });
    }

    function moveFocus(delta) {
        setFocus(focusIndex + delta);
    }

    /** OK: на кнопке — нажать; на текстовом поле — начать ввод (фокус → клавиатура);
     *  на переключателе — следующее значение. */
    function activateFocused() {
        const el = focusables[focusIndex];
        if (!el) return;
        if (el.classList.contains('settings-btn')) { stopEditing(); el.click(); }
        else if (el.tagName === 'INPUT') {
            el.focus();
            // курсор в конец — править URL обычно приходится с хвоста
            try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) { /* type=password */ }
        }
        else if (el.classList.contains('settings-choice')) {
            const f = FIELDS.find(field => inputs[field.key] === el);
            const idx = f.options.findIndex(o => o.value === choiceValues[f.key]);
            choiceValues[f.key] = f.options[(idx + 1) % f.options.length].value;
            renderChoice(f);
        }
    }

    /** opts.focus — ключ поля, на котором встать (addonUrl…); opts.note — пояснение над полями. */
    function open(defaults, opts = {}) {
        if (!container) return;
        populate(defaults);
        if (opts.note) {
            const note = document.createElement('div');
            note.className = 'settings-note';
            note.textContent = opts.note;
            container.insertBefore(note, container.firstChild);
        }
        container.classList.remove('hidden');
        container.scrollTop = 0;
        setFocus(Math.max(0, focusables.indexOf(inputs[opts.focus])));
    }

    function close() {
        if (!container) return;
        stopEditing();
        container.classList.add('hidden');
    }

    function toggle(defaults) {
        isOpen() ? close() : open(defaults);
    }

    function isOpen() {
        return !!container && !container.classList.contains('hidden');
    }

    /**
     * Instellingen voor de telefoonpagina «Alle instellingen» (tools/webos/service/phone-setup.js):
     * alles behalve de eigen afspeellijst en de ondertitel-account (die staan al op de eerste pagina) en
     * knoppen. Wachtwoorden: alleen of er een is, nooit de waarde.
     */
    const PHONE_SKIP = ['ownType', 'ownName', 'ownUrl', 'ownUser', 'ownPass', 'ownEpg', 'ownGroups', 'subLang', 'osKey', 'osUser', 'osPass'];
    const SECRET = ['mqttPassword'];
    function phoneFields() {
        const stored = loadStored();
        let section = '';
        return fields().filter(f => {
            if (f.section) section = f.section;
            f._section = section;
            return f.type !== 'button' && PHONE_SKIP.indexOf(f.key) < 0;
        }).map(f => {
            const out = { key: f.key, label: f.label, section: f._section };
            if (f.type === 'choice') {
                out.type = 'choice';
                out.options = f.options.map(o => ({ value: String(o.value), label: o.label }));
                out.value = String(stored[f.key] != null && stored[f.key] !== '' ? stored[f.key] : (CHOICE_DEFAULTS[f.key] || ''));
            } else if (SECRET.indexOf(f.key) >= 0) {
                out.type = 'password';
                out.hasValue = !!stored[f.key];
            } else {
                out.type = 'text';
                out.value = String(stored[f.key] || '');
            }
            return out;
        });
    }

    /** Записать часть настроек, не открывая экран (мастер первого запуска): patch поверх сохранённого. */
    function saveValues(patch) {
        saveStored(Object.assign(loadStored(), patch));
    }

    return {
        getStored: loadStored,
        init, open, close, toggle, isOpen, moveFocus, activateFocused, changeValue,
        isEditing, stopEditing, getEffectiveConfig, saveValues, languageOptions, phoneFields
    };
})();

if (typeof module !== 'undefined') module.exports = { SettingsUI };
