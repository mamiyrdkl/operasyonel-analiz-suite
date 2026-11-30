// Crew Delay Analysis Utilities
// Vardiya, OTP ve gecikme hesaplama fonksiyonları

export interface FlightRecord {
  id: number;
  flightNumber: string;
  date: string;
  departureAirport: string;
  arrivalAirport: string;
  std: string;           // Scheduled Time of Departure (UTC) - HH:MM
  atd: string;           // Actual Time of Departure (UTC) - HH:MM
  delayMinutes: number;  // Gecikme süresi (dakika)
  delayCode: string;     // IATA gecikme kodu
  delaySubcode: string;  // Alt kod
  delayDescription: string; // Gecikme açıklaması
  isCrewDelay: boolean;  // Ekip kaynaklı mı?
  shift: 'EARLY' | 'LATE' | 'NIGHT'; // Vardiya
  shiftSupervisor: string; // Vardiya şefi
  crewComment: string;   // Ekip tahsis açıklaması
  acType: string;        // Uçak tipi
  registration: string;  // Uçak tescil
}

export interface ShiftSummary {
  shift: 'EARLY' | 'LATE' | 'NIGHT';
  shiftLabel: string;
  timeRange: string;
  totalFlights: number;
  delayedFlights: number;
  crewDelayedFlights: number;
  totalCrewDelayMinutes: number;
  avgCrewDelayMinutes: number;
  otp: number;
  supervisor: string;
}

export interface OverallStats {
  totalFlights: number;
  totalDelayedFlights: number;
  crewDelayedFlights: number;
  totalDelayMinutes: number;
  totalCrewDelayMinutes: number;
  otp: number;
  crewDelayPercentage: number; // Ekip gecikmelerinin toplam gecikmelere oranı
  avgCrewDelayMinutes: number;
}

// IATA Crew-related delay codes (6x serisi - ekip kaynaklı gecikmeler)
// 61: Flight Deck Crew (Pilot)
// 62: Cabin Crew shortage/late
// 63: Crew booking error
// 64: Crew training
// 65: Crew special request / Crew absence
// 66: Late crew (other reasons)
// 67: Crew legality (legal rest requirements)
export const CREW_DELAY_CODES = ['61', '62', '63', '64', '65', '66', '67', '68', '69'];

export const CREW_DELAY_CODE_DESCRIPTIONS: Record<string, string> = {
  '61': 'Kokpit Ekibi - Kaptan/F.O. Eksik veya Geç',
  '62': 'Kabin Ekibi - Eksik veya Geç',
  '63': 'Ekip Planlama Hatası',
  '64': 'Ekip Eğitim',
  '65': 'Ekip Devamsızlık / Özel Talep',
  '66': 'Ekip Geç Kalma (Diğer)',
  '67': 'Ekip Legalite (Yasal Dinlenme)',
  '68': 'Ekip Sağlık / Revir',
  '69': 'Ekip - Diğer Sebepler',
};

/**
 * UTC saatine göre vardiya belirler
 * Early:  07:01 - 15:00 UTC
 * Late:   15:01 - 23:00 UTC
 * Night:  23:01 - 07:00 UTC
 */
export function getShift(timeStr: string): 'EARLY' | 'LATE' | 'NIGHT' {
  if (!timeStr) return 'NIGHT';
  
  const parts = timeStr.replace(/[^\d:]/g, '').split(':');
  const hours = parseInt(parts[0], 10);
  const minutes = parseInt(parts[1] || '0', 10);
  const totalMinutes = hours * 60 + minutes;

  // Early: 07:01 (421) - 15:00 (900)
  if (totalMinutes >= 421 && totalMinutes <= 900) return 'EARLY';
  // Late: 15:01 (901) - 23:00 (1380)
  if (totalMinutes >= 901 && totalMinutes <= 1380) return 'LATE';
  // Night: 23:01 (1381) - 07:00 (420) (gece yarısı geçişi)
  return 'NIGHT';
}

export function getShiftLabel(shift: 'EARLY' | 'LATE' | 'NIGHT'): string {
  switch (shift) {
    case 'EARLY': return '🌅 Early Vardiya';
    case 'LATE': return '🌇 Late Vardiya';
    case 'NIGHT': return '🌙 Night Vardiya';
  }
}

export function getShiftTimeRange(shift: 'EARLY' | 'LATE' | 'NIGHT'): string {
  switch (shift) {
    case 'EARLY': return '07:01 - 15:00 UTC';
    case 'LATE': return '15:01 - 23:00 UTC';
    case 'NIGHT': return '23:01 - 07:00 UTC';
  }
}

export function isCrewDelayCode(code: string): boolean {
  if (!code) return false;
  const normalized = code.toString().trim();
  return CREW_DELAY_CODES.includes(normalized) || normalized.startsWith('6');
}

/**
 * Gecikme değerini dakikaya çevir
 * Excel'den gelen farklı formatları handle eder:
 * - HMM/HHMM format: 327 → 3h 27m → 207 dakika
 * - Excel time serial: 0.14375 → 3:27 → 207 dakika  
 * - String "3:27" → 207 dakika
 * - Düz dakika (< 100): 45 → 45 dakika
 */
export function parseDelayValue(raw: string | number): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  
  const val = typeof raw === 'number' ? raw : raw;
  const numVal = Number(val);

  // Excel time serial (0 < val < 1) → gün kesri, dakikaya çevir
  if (!isNaN(numVal) && numVal > 0 && numVal < 1) {
    return Math.round(numVal * 1440); // 1440 = 24*60
  }

  // String with colon "3:27" or "03:27" → hours:minutes
  const str = String(val).trim();
  const colonMatch = str.match(/^(\d{1,2}):(\d{2})$/);
  if (colonMatch) {
    const h = parseInt(colonMatch[1], 10);
    const m = parseInt(colonMatch[2], 10);
    return h * 60 + m;
  }

  // Pure number
  if (!isNaN(numVal)) {
    const intVal = Math.round(numVal);
    
    // < 100: treat as plain minutes (15, 30, 45, 60, 90 etc.)
    if (intVal < 100) return intVal;
    
    // >= 100: HMM/HHMM format check
    // 327 → hours=3, mins=27 → valid (27 < 60) → 207 minutes
    // 199 → hours=1, mins=99 → invalid (99 >= 60) → treat as plain minutes
    const mins = intVal % 100;
    const hours = Math.floor(intVal / 100);
    if (mins < 60 && hours < 24) {
      return hours * 60 + mins;
    }
    
    // Otherwise treat as plain minutes
    return intVal;
  }

  return parseInt(str, 10) || 0;
}

/**
 * Gecikme dakikası hesapla (STD ve ATD arasındaki fark)
 */
export function calculateDelayMinutes(std: string, atd: string): number {
  if (!std || !atd) return 0;
  
  const parseTime = (t: string) => {
    const clean = t.replace(/[^\d:]/g, '');
    const parts = clean.split(':');
    return parseInt(parts[0], 10) * 60 + parseInt(parts[1] || '0', 10);
  };

  const stdMin = parseTime(std);
  let atdMin = parseTime(atd);

  // Gece yarısı geçişi kontrolü (atd < std ise ertesi gün)
  if (atdMin < stdMin - 120) { // 2 saatten fazla erken ise gece yarısı geçişi
    atdMin += 1440; // 24 saat ekle
  }

  const diff = atdMin - stdMin;
  return diff > 0 ? diff : 0;
}

/**
 * OTP hesapla: (Zamanında + 14dk'ya kadar gecikenler) / Toplam × 100
 * Industry standardı: 15dk'nın altındaki gecikmeler "on-time" sayılır
 */
export function calculateOTP(flights: FlightRecord[]): number {
  if (flights.length === 0) return 0;
  const onTimeCount = flights.filter(f => f.delayMinutes < 15).length;
  return (onTimeCount / flights.length) * 100;
}

/**
 * Genel istatistikleri hesapla
 */
export function calculateOverallStats(flights: FlightRecord[]): OverallStats {
  const totalFlights = flights.length;
  const delayedFlights = flights.filter(f => f.delayMinutes >= 15);
  const crewDelayedFlights = flights.filter(f => f.isCrewDelay && f.delayMinutes >= 15);

  const totalDelayMinutes = delayedFlights.reduce((sum, f) => sum + f.delayMinutes, 0);
  const totalCrewDelayMinutes = crewDelayedFlights.reduce((sum, f) => sum + f.delayMinutes, 0);

  return {
    totalFlights,
    totalDelayedFlights: delayedFlights.length,
    crewDelayedFlights: crewDelayedFlights.length,
    totalDelayMinutes,
    totalCrewDelayMinutes,
    otp: calculateOTP(flights),
    crewDelayPercentage: delayedFlights.length > 0 
      ? (crewDelayedFlights.length / delayedFlights.length) * 100 
      : 0,
    avgCrewDelayMinutes: crewDelayedFlights.length > 0
      ? totalCrewDelayMinutes / crewDelayedFlights.length
      : 0,
  };
}

/**
 * Vardiya bazlı özet hesapla
 */
export function calculateShiftSummaries(
  flights: FlightRecord[], 
  supervisors: Record<string, string>
): ShiftSummary[] {
  const shifts: ('EARLY' | 'LATE' | 'NIGHT')[] = ['EARLY', 'LATE', 'NIGHT'];

  return shifts.map(shift => {
    const shiftFlights = flights.filter(f => f.shift === shift);
    const delayed = shiftFlights.filter(f => f.delayMinutes >= 15);
    const crewDelayed = shiftFlights.filter(f => f.isCrewDelay && f.delayMinutes >= 15);
    const totalCrewMin = crewDelayed.reduce((s, f) => s + f.delayMinutes, 0);

    return {
      shift,
      shiftLabel: getShiftLabel(shift),
      timeRange: getShiftTimeRange(shift),
      totalFlights: shiftFlights.length,
      delayedFlights: delayed.length,
      crewDelayedFlights: crewDelayed.length,
      totalCrewDelayMinutes: totalCrewMin,
      avgCrewDelayMinutes: crewDelayed.length > 0 ? totalCrewMin / crewDelayed.length : 0,
      otp: calculateOTP(shiftFlights),
      supervisor: supervisors[shift] || 'Atanmadı',
    };
  });
}

/**
 * Excel sütun eşleştirme yardımcı
 * Farklı Excel formatlarını destekler
 */
export const COLUMN_MAPPINGS: Record<string, string[]> = {
  flightNumber: ['flight no', 'flight number', 'uçuş no', 'ucus no', 'sefer no', 'flt no', 'flight', 'uçuş', 'ucus', 'flt', 'sefer'],
  date: ['flight date', 'uçuş tarihi', 'ucus tarihi', 'sefer tarihi', 'dep date', 'std date', 'date', 'tarih'],
  departureAirport: ['dep port', 'dep airport', 'departure', 'origin', 'kalkış', 'kalkis', 'dep', 'from', 'adep'],
  arrivalAirport: ['arr port', 'arr airport', 'arrival', 'destination', 'varış', 'varis', 'arr', 'to', 'ades', 'dest'],
  std: ['scheduled departure', 'planlanan kalkış', 'planlanan kalkis', 'std utc', 'std local', 'scheduled', 'planlanan', 'std', 'sobt'],
  atd: ['actual departure', 'gerçekleşen kalkış', 'gerceklesen kalkis', 'atd utc', 'atd local', 'actual', 'gerçekleşen', 'gerceklesen', 'atd', 'aobt'],
  delayMinutes: ['delay minutes', 'delay min', 'delay time', 'gecikme dakika', 'gecikme dk', 'gecikme süresi', 'gecikme suresi', 'del min', 'duration', 'dakika', 'süre', 'sure', 'dk', 'delay', 'gecikme'],
  delayCode: ['delay code', 'gecikme kodu', 'iata code', 'delay reason code', 'code', 'kod'],
  delaySubcode: ['delay sub code', 'subcode', 'sub code', 'alt kod', 'sub'],
  delayDescription: ['delay description', 'delay desc', 'delay reason', 'gecikme açıklama', 'gecikme aciklama', 'description', 'reason', 'açıklama', 'aciklama'],
  acType: ['aircraft type', 'ac type', 'uçak tipi', 'ucak tipi', 'a/c type', 'actype', 'type'],
  registration: ['registration', 'tail number', 'a/c reg', 'reg', 'tail', 'tescil'],
};

export function matchColumn(header: string): string | null {
  if (!header) return null;
  const normalized = header.toLowerCase().trim().replace(/[\s_-]+/g, ' ');

  // 1. Exact match pass
  for (const [field, aliases] of Object.entries(COLUMN_MAPPINGS)) {
    if (aliases.some(alias => normalized === alias)) {
      return field;
    }
  }

  // 2. Specific matching to prevent cross-matching
  // If it explicitly refers to code/kod, it is delayCode or delaySubcode
  if (normalized.includes('code') || normalized.includes('kod')) {
    if (normalized.includes('sub') || normalized.includes('alt')) return 'delaySubcode';
    return 'delayCode';
  }

  // 3. Fallback: check longest matching aliases first
  const allAliases: { field: string; alias: string }[] = [];
  for (const [field, aliases] of Object.entries(COLUMN_MAPPINGS)) {
    for (const alias of aliases) {
      allAliases.push({ field, alias });
    }
  }
  allAliases.sort((a, b) => b.alias.length - a.alias.length);

  for (const { field, alias } of allAliases) {
    if (normalized.includes(alias) || (alias.length > 3 && normalized.length > 3 && alias.includes(normalized))) {
      return field;
    }
  }

  return null;
}

/**
 * Delay code'a göre renk sınıfı döndür
 */
export function getDelayCodeColor(code: string): string {
  if (!code) return '';
  const num = parseInt(code.toString().trim(), 10);
  if (num >= 61 && num <= 69) return 'bg-red-100 text-red-800 border-red-300';
  if (num >= 41 && num <= 49) return 'bg-amber-100 text-amber-800 border-amber-300'; // Teknik
  if (num >= 31 && num <= 39) return 'bg-blue-100 text-blue-800 border-blue-300';   // Yolcu/Bagaj
  if (num >= 81 && num <= 89) return 'bg-purple-100 text-purple-800 border-purple-300'; // ATC/Hava
  return 'bg-slate-100 text-slate-700 border-slate-300';
}
