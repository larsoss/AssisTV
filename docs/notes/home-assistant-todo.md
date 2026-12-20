# Home Assistant — later verwerken (Ultimate IPTV)

Notities voor het aparte Home Assistant-project. Niets hiervan is nu gebouwd in de add-on.

- **Trakt dubbel:** de add-on scrobbelt nu ook naar Trakt (ha-addon/epg_builder/trakt.js). De tv-app doet dat
  zelf (js/trakt.js). Als beide aan staan, komt elke film twee keer in de geschiedenis. Kiezen: de add-on-Trakt
  uitzetten zodra de tv-app het doet, of de add-on alleen laten scrobbelen voor tv's zonder eigen Trakt-koppeling.
- **Kijklogboek:** de tv-app houdt een eigen logboek bij (js/watch-log.js, localStorage `ultimateiptv.watchlog.v1`).
  De Films & series-kaart in HA kent dat niet; vinkjes in de kaart zouden via MQTT of de add-on moeten komen.
- **Nieuwe app-id:** de add-on start een tv-app via `app_id` uit de registratie (nieuw: io.github.larsoss.ultimateiptv);
  tv's zonder app_id krijgen het oude id (io.github.indoor25.assistv). Na overstap de oude tv-registratie opruimen.
- **Kaartnaam:** `custom:assistv-vod-card` werkt nog als alias; dashboards omzetten naar `custom:ultimate-iptv-vod-card`.
- **Startscherm-stijl:** de HA-kaarten nog in de nieuwe logostijl (donker glas, oranje gloed) zetten.
- **Talen:** add-on en kaarten hebben fr/es; de Assist-scripts (ha-config/iptv-assist-scripts.yaml) nog niet.
