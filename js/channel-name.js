/**
 * Нормализация имени канала для сопоставления плейлиста с EPG.
 *
 * Вынесено в отдельный файл, потому что нужно в двух местах с разным окружением:
 * в ChannelStore на TV и в аддоне HA (Node, ha-addon/epg_builder — туда файл копирует деплой).
 * Реализация должна оставаться одна — иначе совпадения в аддоне и на TV разъедутся.
 *
 * У нашего провайдера нет tvg-id вообще, так что имя — основной и единственный путь
 * сопоставления: убираем маркеры качества/региона и пунктуацию ("Перший HD UA" → "перший").
 */
function normalizeChannelName(name) {
    let s = String(name);
    // «ᵁᴴᴰ», «ʳᵉᶜ» и прочие надстрочные буквы провайдеров → обычные «UHD», «rec» (дальше они уходят как маркеры)
    s = s.replace(/[\u02b0-\u02ff\u1d2c-\u1d6a\u2070-\u209f]+/g, ' $&');   // «1ᵁᴴᴰ» → «1 ᵁᴴᴰ»: отдельным словом
    if (s.normalize) s = s.normalize('NFKC');
    return s
        .toLowerCase()
        // префикс провайдера «16K | », «NL | », «4K | » — короткая метка до вертикальной черты
        .replace(/^\s*[^|]{1,6}\|\s*/, '')
        .replace(/\b(fhd|uhd|hd|sd|4k|8k|16k|orig|ua|international|int|rec|raw|vip|backup)\b/gi, '')
        .replace(/[.,()/|]/g, ' ')
        // «SBS 6» = «SBS6», «NET 5» = «Net5», «NPO 1» = «NPO1», «24 Kitchen» = «24Kitchen»
        .replace(/([a-z\u00e0-\u024f\u0400-\u04ff])\s+(\d)/g, '$1$2')
        .replace(/(\d)\s+([a-z\u00e0-\u024f\u0400-\u04ff])/g, '$1$2')
        // gangbare schrijfwijzen: «Euro Sport» = «Eurosport», «Nat Geo» = «National Geographic», «Discovery Channel» = «Discovery»
        .replace(/\beuro sport/g, 'eurosport')
        .replace(/\bnat geo\b/g, 'national geographic')
        .replace(/(\S) channel\s*$/, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}

if (typeof module !== 'undefined') module.exports = { normalizeChannelName };
