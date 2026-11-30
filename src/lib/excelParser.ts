import * as XLSX from 'xlsx';

export const HEADER_ALIASES = {
    flight: [
        "FLIGHT NO", "UCUS NO", "UÇUŞ NO", "SEFER NO", "FLIGHT", "SEFER", "SEFER SAYISI", 
        "UÇUŞ", "FLİGHT", "FLİGHT NO", "UCUS", "FLT", "FLT NO", "SEFER NO.", "UÇUŞ NO.", 
        "F.NO", "FLIGHT NUMBER", "FLIGHT_NO", "SEFER_NO", "UCUS_NO"
    ],
    depPort: [
        "DEP PORT", "DEP", "KALKIS", "KALKIŞ", "ORIGIN", "NEREDEN", "DEP.", "ORİGİN", 
        "DEPARTURE", "ADEP", "FROM", "ORIG", "DEP AIRPORT", "KALKIS YERI", "KALKIŞ YERİ"
    ],
    arrPort: [
        "ARR PORT", "ARR", "VARIS", "VARIŞ", "DEST", "NEREYE", "ARR.", "ADES", 
        "DESTINATION", "ARRIVAL", "TO", "ARR AIRPORT", "VARIS YERI", "VARIŞ YERİ"
    ],
    std: [
        "STD", "PLANLANAN KALKIS", "PLANLANAN KALKIŞ", "SCHED DEP", "STD LOCAL", "STD (LOCAL)", 
        "SAAT", "TİME", "TIME", "SÜRE", "SURE", "S.T.D.", "STD.", "SCHED", "STD UTC", 
        "STD (UTC)", "SOBT", "DEP TIME UTC", "PLANLANAN"
    ],
    atd: [
        "ATD", "GERCEKLESEN KALKIS", "GERÇEKLEŞEN KALKIŞ", "ACTUAL DEP", "ATD LOCAL", 
        "ATD (LOCAL)", "ATD UTC", "ATD (UTC)", "AOBT", "ACTUAL", "GERCEKLESEN", "GERÇEKLEŞEN"
    ],
    sta: [
        "STA", "PLANLANAN VARIS", "PLANLANAN VARIŞ", "SCHED ARR", "SIBT"
    ],
    ata: [
        "ATA", "GERCEKLESEN VARIS", "GERÇEKLEŞEN VARIŞ", "ACTUAL ARR", "AIBT"
    ],
    dateLong: [
        "STD LONG", "STD DATE", "TARIH", "TARİH", "FLIGHT DATE", "SEFER TARİHİ", "SEFER TARIHI", 
        "DATE", "GUN", "GÜN", "TARİH (LOCAL)", "TARIH (LOCAL)", "FLIGHT_DATE", "DEP DATE", 
        "UÇUŞ TARİHİ", "UCUS TARIHI"
    ],
    dateUtc: ["DEP TIME UTC", "STD (UTC)", "STD UTC"],
    dateLocal: ["DEP TIME LOCAL", "STD (LOCAL)", "STD LOCAL"],
    remark: [
        "CREW TRACKING REMARK", "REMARK", "ACIKLAMA", "AÇIKLAMA", "NOTE", "NOT", 
        "DESCRIPTION", "DESC", "DELAY DESCRIPTION", "DELAY REASON", "REMARKS", "NOTES", 
        "GECIKME ACIKLAMASI", "GECİKME AÇIKLAMASI"
    ]
};

/** Normalizes a string for robust matching across Turkish/English uppercase and whitespace */
export function normStr(s: any): string {
    if (s === null || s === undefined) return "";
    return String(s)
        .replace(/\u00A0/g, ' ')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toUpperCase()
        .replace(/İ/g, 'I')
        .replace(/Ğ/g, 'G')
        .replace(/Ü/g, 'U')
        .replace(/Ş/g, 'S')
        .replace(/Ö/g, 'O')
        .replace(/Ç/g, 'C');
}

export function cleanStr(s: any): string {
    if (s === null || s === undefined) return "";
    return String(s)
        .replace(/\u00A0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function findColumnIndex(row: any[], possibleNames: string[]): number {
    const normRow = row.map(x => normStr(x));
    const normPossible = possibleNames.map(x => normStr(x));
    
    // 1. Exact strict match
    for (const name of normPossible) {
        const idx = normRow.indexOf(name);
        if (idx !== -1) return idx;
    }
    
    // 2. Partial match fallback (Flexible detection)
    for (const name of normPossible) {
        const idx = normRow.findIndex(cell => cell.includes(name) || (name.length > 3 && cell.length > 3 && name.includes(cell)));
        if (idx !== -1) return idx;
    }
    
    return -1;
}

export function parseFlightDate(value: any, isLocal: boolean = false): Date | null {
    if (value === null || value === undefined || value === '') return null;
    
    // 1. JavaScript Date instance
    if (value instanceof Date && !isNaN(value.getTime())) {
        return value;
    }

    // 2. Excel numeric serial (e.g. 46108 or string "46108")
    const numVal = Number(value);
    if (!isNaN(numVal) && numVal > 20000 && numVal < 90000) {
        const adjustment = isLocal ? -0.125 : 0;
        const d = new Date(Date.UTC(1899, 11, 30) + (numVal + adjustment) * 86400000);
        return isNaN(d.getTime()) ? null : d;
    }

    const str = String(value).trim();

    // 3. ISO format: YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
    const ymdMatch = str.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
    if (ymdMatch) {
        const y = parseInt(ymdMatch[1], 10);
        const m = parseInt(ymdMatch[2], 10) - 1;
        const d = parseInt(ymdMatch[3], 10);
        const dt = new Date(Date.UTC(y, m, d));
        return isNaN(dt.getTime()) ? null : dt;
    }

    // 4. European / Turkish format: DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
    const dmyMatch = str.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
    if (dmyMatch) {
        const d = parseInt(dmyMatch[1], 10);
        const m = parseInt(dmyMatch[2], 10) - 1;
        let y = parseInt(dmyMatch[3], 10);
        if (y < 100) y += 2000;
        const dt = new Date(Date.UTC(y, m, d));
        return isNaN(dt.getTime()) ? null : dt;
    }

    // 5. Standard Date parse fallback
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime()) && parsed.getFullYear() > 1990 && parsed.getFullYear() < 2100) {
        return parsed;
    }

    return null;
}

export function extractDelayColumns(headerRow: any[]) {
    const delayCols: { codeIdx: number; timeIdx: number }[] = [];
    const normHeaders = headerRow.map(h => normStr(h));
    
    // Keywords for delay duration / time columns
    const timeKeywords = [
        "TIME", "SURE", "DURATION", "DAKIKA", "DK", "MIN", "MINS", "MINUTES", 
        "DELAY MIN", "GECIKME SURE", "DELAY DURATION", "DELAY TIME"
    ];

    normHeaders.forEach((c, idx) => {
        const isCodeCol = (
            c.includes("DELAY CODE") || 
            c.includes("GECIKME KODU") || 
            (c.includes("CODE") && (c.includes("DLY") || c.includes("GEC") || c.includes("DELAY"))) ||
            c === "CODE" || c === "KOD" || c === "DELAY CODE" || c === "IATA" || c === "DELAY REASON CODE"
        );

        if (isCodeCol) {
            const suffix = c.replace(/[^0-9]/g, '');
            let tCol = -1;

            // 1. Same suffix match (e.g. DELAY CODE 1 with DL TIME 1)
            tCol = normHeaders.findIndex((h, hIdx) => {
                if (hIdx === idx) return false;
                const hSuffix = h.replace(/[^0-9]/g, '');
                const isTime = timeKeywords.some(kw => h.includes(kw));
                return isTime && (suffix === "" || hSuffix === suffix);
            });

            // 2. Adjacent column check (check previous and next column)
            if (tCol === -1 && idx > 0) {
                const prev = normHeaders[idx - 1];
                if (timeKeywords.some(kw => prev.includes(kw))) tCol = idx - 1;
            }
            if (tCol === -1 && idx < normHeaders.length - 1) {
                const next = normHeaders[idx + 1];
                if (timeKeywords.some(kw => next.includes(kw))) tCol = idx + 1;
            }

            // 3. Any time column
            if (tCol === -1) {
                tCol = normHeaders.findIndex((h, hIdx) => {
                    if (hIdx === idx) return false;
                    return timeKeywords.some(kw => h.includes(kw));
                });
            }

            if (tCol !== -1 && !delayCols.some(dc => dc.codeIdx === idx)) {
                delayCols.push({ codeIdx: idx, timeIdx: tCol });
            }
        }
    });

    // Fallback: standard numbering aliases
    if (delayCols.length === 0) {
        const stdDelayGroups = [1, 2, 3, 4].map(n => ({ 
            c: [`DELAY CODE ${n}`, `GECIKME KODU ${n}`, `CODE ${n}`, `KOD ${n}`], 
            t: [`DL TIME ${n}`, `GECIKME SURESI ${n}`, `TIME ${n}`, `SURE ${n}`, `DELAY MIN ${n}`] 
        }));
        stdDelayGroups.forEach(g => {
            const ci = findColumnIndex(headerRow, g.c);
            const ti = findColumnIndex(headerRow, g.t);
            if (ci !== -1 && ti !== -1 && !delayCols.some(dc => dc.codeIdx === ci)) {
                delayCols.push({ codeIdx: ci, timeIdx: ti });
            }
        });
    }

    // Final fallback: single generic code col and single generic time col
    if (delayCols.length === 0) {
        const codeIdx = normHeaders.findIndex(h => h.includes("CODE") || h.includes("KOD"));
        const timeIdx = normHeaders.findIndex(h => timeKeywords.some(kw => h.includes(kw)));
        if (codeIdx !== -1 && timeIdx !== -1 && codeIdx !== timeIdx) {
            delayCols.push({ codeIdx, timeIdx });
        }
    }
    
    return delayCols;
}

/**
 * Gecikme süresini dakikaya çevir
 * HMM/HHMM format: 327 → 3h 27m → 207 dakika
 * Excel time serial: 0.14375 → 207 dakika
 * String "3:27" → 207 dakika
 * Düz dakika (< 100): 45 → 45 dakika
 */
export function parseDelayTime(raw: any): number {
    if (raw === null || raw === undefined || raw === '') return 0;
    const numVal = Number(raw);
    
    // Excel time serial (0 < val < 1)
    if (!isNaN(numVal) && numVal > 0 && numVal < 1) {
        return Math.round(numVal * 1440);
    }
    
    // String with colon "3:27" or "03:27"
    const str = String(raw).trim();
    const colonMatch = str.match(/^(\d{1,2}):(\d{2})$/);
    if (colonMatch) {
        return parseInt(colonMatch[1], 10) * 60 + parseInt(colonMatch[2], 10);
    }
    
    // Pure number
    if (!isNaN(numVal)) {
        const intVal = Math.round(numVal);
        if (intVal < 100) return intVal;
        
        // HMM/HHMM format: 327 → 3*60+27 = 207
        const mins = intVal % 100;
        const hours = Math.floor(intVal / 100);
        if (mins < 60 && hours < 24) {
            return hours * 60 + mins;
        }
        return intVal;
    }

    // String with suffix like "45 min" or "45 dk"
    const cleaned = str.replace(/[^0-9]/g, '');
    return parseInt(cleaned, 10) || 0;
}

// Standard IATA Crew Delay Code descriptions
const STANDARD_CREW_CODES: Record<string, string> = {
    '61': 'Kokpit Ekibi - Kaptan/F.O. Eksik veya Geç',
    '62': 'Kabin Ekibi - Eksik veya Geç',
    '63': 'Ekip Planlama / Rezervasyon Hatası',
    '64': 'Ekip Eğitim',
    '64B': 'Kokpit personelinin görev süresi aşımı',
    '64D': 'Ekip planlaması veya ekip kontrol hatası',
    '64E': 'Ekip Kaynaklı - Diğer (64E)',
    '65': 'Ekip Devamsızlık / Özel Talep',
    '66': 'Ekip Geç Kalma (Diğer)',
    '67': 'Ekip Legalite (Yasal Dinlenme)',
    '67B': 'Kabin ekibi görev süresi aşımı',
    '67E': 'Ekip planlaması veya ekip kontrol hatası',
    '67F': 'Yedek Kabin Ekibi beklenmesi',
    '68': 'Ekip Sağlık / Revir',
    '69': 'Ekip - Diğer Sebepler',
    '94': 'Kabin ekibinin bağlantılı seferi',
    '94A': 'Kabin ekibinin planlı uçuşa geç kalması',
    '94B': 'Kabin ekibinin planlı uçuşa geç kalması',
    '95': 'Tüm ekibin bağlantılı seferi',
    '95A': 'Tüm ekibin planlı uçuşa geç kalması',
    '95B': 'Tüm ekibin planlı uçuşa geç kalması',
    '95C': 'Kokpit ekibinin planlı uçuşa geç kalması',
    '95D': 'Kokpit ekibinin planlı uçuşa geç kalması'
};

/**
 * Gecikme kodunu ayarlardaki kodlarla eşleştir
 * Öncelik kullanıcı ayarlarında; bulunamazsa standart IATA ekip gecikme kodları kullanılır.
 */
export function matchDelayCode(code: string, delayCodes: { code: string; desc: string }[] = []): { code: string; desc: string } | null {
    if (!code) return null;
    const norm = String(code).trim().toUpperCase();

    // 1. Check user configured delay codes
    const found = delayCodes.find(c => c.code.trim().toUpperCase() === norm);
    if (found) return found;

    // 2. Check standard IATA crew delay descriptions
    if (STANDARD_CREW_CODES[norm]) {
        return { code: norm, desc: STANDARD_CREW_CODES[norm] };
    }

    // 3. Fallback for subcodes or general crew prefix (6x, 94x, 95x)
    if (norm.startsWith('6') || norm.startsWith('94') || norm.startsWith('95')) {
        return { code: norm, desc: `Ekip Gecikmesi (${norm})` };
    }

    return null;
}
