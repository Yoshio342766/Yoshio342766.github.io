// map.js  使い方: map.html?trip=2026-11-08

const TSV_URL  = 'data/Geocode_places2.tsv';
const JSON_URL = 'json/treeview.json';

// 日付ごとの色（マーカー名 → 凡例の色）
const COLORS = [
    ['red', '#d63e2a'], ['blue', '#38aadd'], ['green', '#72b026'],
    ['purple', '#d252b9'], ['orange', '#f69730'], ['darkred', '#a23336'],
    ['darkgreen', '#728224'], ['cadetblue', '#436978'], ['darkpurple', '#5b396b']
];

const map = L.map('map', { center: [36.5, 138.0], zoom: 7 });
L.tileLayer('https://tile.openstreetmap.jp/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '&copy; <a href="https://openstreetmap.jp">OpenStreetMap Japan</a> contributors'
}).addTo(map);

function showError(msg) {
    const div = document.createElement('div');
    div.style.cssText = 'position:absolute;z-index:1000;top:10px;left:50px;background:#fff;padding:8px 12px;border-radius:6px;';
    div.textContent = msg;
    document.body.appendChild(div);
}

// TSV: 日付 / 名前 / 備考 / [緯度,経度] / 緯度 / 経度 / 連番 / 都道府県
function parseTsv(text) {
    return text.split(/\r?\n/).filter(l => l.trim() !== '').map(line => {
        const c = line.split('\t');
        return { date: c[0], name: c[1] || '', note: c[2] || '', lat: parseFloat(c[4]), lng: parseFloat(c[5]) };
    }).filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && !isNaN(r.lat) && !isNaN(r.lng));
}

// 同一座標のピンを黄金角の渦巻き状にずらす（Geocode_places.py の _dedupe_marker_position と同じ）
const DEDUPE_BASE_OFFSET_DEG = 0.00015;
const GOLDEN_ANGLE_DEG = 137.508;

function dedupeMarkerPosition(lat, lng, usageCounts) {
    const key = `${lat.toFixed(6)},${lng.toFixed(6)}`;
    const occurrence = usageCounts.get(key) || 0;
    usageCounts.set(key, occurrence + 1);

    if (occurrence === 0) return [lat, lng];

    const angle = occurrence * GOLDEN_ANGLE_DEG * Math.PI / 180;
    const radius = DEDUPE_BASE_OFFSET_DEG * Math.sqrt(occurrence);
    const latOffset = radius * Math.cos(angle);
    const lngOffset = radius * Math.sin(angle) / Math.cos(lat * Math.PI / 180);
    return [lat + latOffset, lng + lngOffset];
}

function makePopup(r) {
    const box = document.createElement('div');
    const d = document.createElement('div'); d.textContent = r.date;
    const n = document.createElement('div'); n.textContent = r.note ? `${r.name} // ${r.note}` : r.name;
    const a = document.createElement('a');
    a.href = `https://www.google.com/maps/search/?api=1&query=${r.lat},${r.lng}`;
    a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.textContent = 'Googleマップで開く';
    box.append(d, n, a);
    return L.popup({ maxWidth: 250 }).setContent(box);
}

async function main() {
    const trip = new URLSearchParams(location.search).get('trip');
    if (!trip) return showError('?trip=YYYY-MM-DD を指定してください。');

    const [tsvText, json] = await Promise.all([
        fetch(TSV_URL).then(r => { if (!r.ok) throw new Error(TSV_URL); return r.text(); }),
        fetch(JSON_URL).then(r => { if (!r.ok) throw new Error(JSON_URL); return r.json(); })
    ]);

    // 旅の開始日一覧（昇順）。この旅の終わり = 次の旅の開始日の前日まで
    const starts = json.tree_detail.map(t => t.text.slice(0, 10)).sort();
    if (!starts.includes(trip)) return showError(`旅 ${trip} が見つかりません。`);
    const next = starts[starts.indexOf(trip) + 1] || '9999-12-31';

    const rows = parseTsv(tsvText).filter(r => r.date >= trip && r.date < next);
    if (rows.length === 0) return showError('該当する地点がありません。');

    const title = json.tree_detail.find(t => t.text.startsWith(trip)).text;
    document.title = title;

    // 同一座標のピンをずらした表示位置を、TSV の行順に計算する（旅全体で通算）
    const usageCounts = new Map();
    rows.forEach(r => {
        [r.dispLat, r.dispLng] = dedupeMarkerPosition(r.lat, r.lng, usageCounts);
    });

    // 日付ごとにグループ化
    const days = [...new Set(rows.map(r => r.date))].sort();
    const overlays = {};
    days.forEach((day, i) => {
        const [color, hex] = COLORS[i % COLORS.length];
        const group = L.featureGroup();
        const icon = L.AwesomeMarkers.icon({
            markerColor: color, iconColor: 'white', icon: 'info-sign', prefix: 'glyphicon'
        });
        rows.filter(r => r.date === day).forEach(r => {
            L.marker([r.dispLat, r.dispLng], { icon })
                .bindPopup(makePopup(r))
                .bindTooltip(`${r.date}_${r.name}`, { sticky: true })
                .addTo(group);
        });
        group.addTo(map);
        // 凡例（色付きの丸 + 日付）
        const label = `<span style="display:inline-flex;align-items:center;">` +
            `<span style="display:inline-block;width:12px;height:12px;border-radius:50%;` +
            `background:${hex};border:1px solid #333;margin-right:6px;flex-shrink:0;"></span>${day}</span>`;
        overlays[label] = group;
    });

    L.control.layers({}, overlays, { position: 'topright', collapsed: false }).addTo(map);
    map.fitBounds(rows.map(r => [r.dispLat, r.dispLng]));
}

main().catch(e => { console.error(e); showError('データの読み込みに失敗しました: ' + e.message); });
