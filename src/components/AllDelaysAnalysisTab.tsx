'use client';

import { useState, useMemo, useRef } from 'react';
import {
  Upload, Clock, Filter, BarChart3, FileSpreadsheet,
  ChevronDown, ChevronUp, Search, X, Layers, Activity,
  TrendingUp, AlertCircle,
} from 'lucide-react';
import {
  matchColumn,
  parseDelayValue,
  calculateDelayMinutes,
  getShift,
} from '@/lib/crewDelayUtils';

// ========== TYPES ==========
interface DelayRecord {
  id: number;
  flightNumber: string;
  date: string;
  departureAirport: string;
  arrivalAirport: string;
  std: string;
  atd: string;
  delayMinutes: number;
  delayCode: string;
  delayDescription: string;
  acType: string;
  registration: string;
  shift: 'EARLY' | 'LATE' | 'NIGHT';
}

type ViewMode = 'byCode' | 'byShift';

interface ColumnMapping {
  [excelCol: string]: string | null;
}

// ========== HELPERS ==========
const SHIFT_COLORS = {
  EARLY: { bg: 'bg-amber-500', light: 'bg-amber-50', border: 'border-amber-200', text: 'text-amber-800', bar: '#f59e0b' },
  LATE:  { bg: 'bg-orange-500', light: 'bg-orange-50', border: 'border-orange-200', text: 'text-orange-800', bar: '#f97316' },
  NIGHT: { bg: 'bg-indigo-600', light: 'bg-indigo-50', border: 'border-indigo-200', text: 'text-indigo-800', bar: '#4f46e5' },
};

const SHIFT_LABELS = { EARLY: '🌅 Early', LATE: '🌇 Late', NIGHT: '🌙 Night' };

/** Group an array of [delayMinutes] into a minute-keyed map of counts */
function buildMinuteMap(minutes: number[]): Record<number, number> {
  const map: Record<number, number> = {};
  minutes.forEach(m => {
    if (m > 0) map[m] = (map[m] || 0) + 1;
  });
  return map;
}

/** Render a compact horizontal bar for a minute value */
function MinuteBar({
  minute,
  count,
  maxCount,
  barColor,
  onClick,
  expanded,
}: {
  minute: number;
  count: number;
  maxCount: number;
  barColor: string;
  onClick: () => void;
  expanded: boolean;
}) {
  const pct = maxCount > 0 ? (count / maxCount) * 100 : 0;
  return (
    <button
      onClick={onClick}
      className={`w-full text-left flex items-center gap-2 px-2 py-[3px] rounded transition-colors hover:bg-slate-50 ${expanded ? 'bg-slate-50 ring-1 ring-slate-200' : ''}`}
    >
      {/* Minute label */}
      <span className="text-[10px] font-mono font-bold text-slate-500 w-10 text-right shrink-0">
        {minute}dk
      </span>
      {/* Bar */}
      <div className="flex-1 h-3 bg-slate-100 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: barColor }}
        />
      </div>
      {/* Count */}
      <span className="text-[10px] font-bold text-slate-700 w-6 text-right shrink-0">{count}</span>
      {/* Chevron */}
      {expanded
        ? <ChevronUp className="w-3 h-3 text-slate-400 shrink-0" />
        : <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />}
    </button>
  );
}

// ========== MAIN COMPONENT ==========
export default function AllDelaysAnalysisTab() {
  const [records, setRecords] = useState<DelayRecord[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [fileName, setFileName] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('byCode');
  const [searchTerm, setSearchTerm] = useState('');
  const [shiftFilter, setShiftFilter] = useState<'ALL' | 'EARLY' | 'LATE' | 'NIGHT'>('ALL');
  const [expandedKey, setExpandedKey] = useState<string | null>(null); // "<groupKey>|<minute>"
  const [showColumnMapper, setShowColumnMapper] = useState(false);
  const [excelHeaders, setExcelHeaders] = useState<string[]>([]);
  const [excelRows, setExcelRows] = useState<string[][]>([]);
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ========== FILTERED DATA ==========
  const filtered = useMemo(() => {
    let r = records;
    if (shiftFilter !== 'ALL') r = r.filter(f => f.shift === shiftFilter);
    if (searchTerm) {
      const t = searchTerm.toLowerCase();
      r = r.filter(f =>
        f.delayCode.toLowerCase().includes(t) ||
        f.flightNumber.toLowerCase().includes(t) ||
        f.delayDescription.toLowerCase().includes(t)
      );
    }
    return r;
  }, [records, shiftFilter, searchTerm]);

  // ========== BY CODE GROUPS ==========
  const byCodeGroups = useMemo(() => {
    const map: Record<string, { code: string; desc: string; minutes: number[]; flights: DelayRecord[] }> = {};
    filtered.forEach(f => {
      const code = f.delayCode || 'N/A';
      if (!map[code]) map[code] = { code, desc: f.delayDescription || '', minutes: [], flights: [] };
      map[code].minutes.push(f.delayMinutes);
      map[code].flights.push(f);
    });
    return Object.values(map).sort((a, b) => b.flights.length - a.flights.length);
  }, [filtered]);

  // ========== BY SHIFT GROUPS ==========
  const byShiftGroups = useMemo(() => {
    const shifts: ('EARLY' | 'LATE' | 'NIGHT')[] = ['EARLY', 'LATE', 'NIGHT'];
    return shifts.map(shift => ({
      shift,
      flights: filtered.filter(f => f.shift === shift),
      minutes: filtered.filter(f => f.shift === shift).map(f => f.delayMinutes),
    }));
  }, [filtered]);

  // ========== FILE HANDLING ==========
  const handleFile = async (file: File) => {
    setFileName(file.name);
    const XLSX = (await import('xlsx')).default;
    const data = await file.arrayBuffer();
    const wb = XLSX.read(data, { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const jsonData = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 });
    if (jsonData.length < 2) return;

    const headers = (jsonData[0] as string[]).map(h => String(h || '').trim());
    const rows = jsonData.slice(1).filter((row: string[]) =>
      row.some(cell => cell !== null && cell !== undefined && String(cell).trim() !== '')
    ) as string[][];

    const autoMapping: ColumnMapping = {};
    headers.forEach(h => {
      const match = matchColumn(h);
      if (match) autoMapping[h] = match;
    });

    setExcelHeaders(headers);
    setExcelRows(rows);
    setColumnMapping(autoMapping);

    const mappedFields = new Set(Object.values(autoMapping).filter(Boolean));
    if (mappedFields.has('flightNumber') || mappedFields.has('delayCode')) {
      processData(headers, rows, autoMapping);
    } else {
      setShowColumnMapper(true);
    }
  };

  const processData = (headers: string[], rows: string[][], mapping: ColumnMapping) => {
    const val = (row: string[], field: string) => {
      const idx = headers.findIndex(h => mapping[h] === field);
      return idx === -1 ? '' : String(row[idx] || '').trim();
    };

    const processed: DelayRecord[] = rows.map((row, idx) => {
      const std = val(row, 'std');
      const atd = val(row, 'atd');
      const rawDelay = val(row, 'delayMinutes');
      let mins = 0;
      if (rawDelay) mins = parseDelayValue(rawDelay);
      else if (std && atd) mins = calculateDelayMinutes(std, atd);

      let dateStr = val(row, 'date');
      if (dateStr) {
        const num = Number(dateStr);
        if (!isNaN(num) && num > 40000 && num < 60000) {
          dateStr = new Date((num - 25569) * 86400 * 1000).toISOString().split('T')[0];
        }
      }

      return {
        id: idx + 1,
        flightNumber: val(row, 'flightNumber'),
        date: dateStr,
        departureAirport: val(row, 'departureAirport'),
        arrivalAirport: val(row, 'arrivalAirport'),
        std, atd,
        delayMinutes: mins,
        delayCode: val(row, 'delayCode'),
        delayDescription: val(row, 'delayDescription'),
        acType: val(row, 'acType'),
        registration: val(row, 'registration'),
        shift: getShift(std || atd),
      };
    }).filter(r => r.delayMinutes > 0);

    setRecords(processed);
    setIsLoaded(true);
    setShowColumnMapper(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault(); setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  // ========== UPLOAD SCREEN ==========
  if (!isLoaded) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 overflow-auto custom-scroll">
        {/* Column Mapper Modal */}
        {showColumnMapper && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[80vh] overflow-auto p-6">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-lg font-bold text-slate-800">📋 Sütun Eşleştirme</h3>
                <button onClick={() => setShowColumnMapper(false)} className="p-2 hover:bg-slate-100 rounded-lg">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-sm text-slate-500 mb-4">
                Excel dosyanızdaki sütunları doğru alanlarla eşleştirin.
              </p>
              <div className="space-y-3">
                {excelHeaders.map(header => (
                  <div key={header} className="flex items-center gap-4">
                    <span className="text-sm font-medium text-slate-700 w-40 truncate" title={header}>{header}</span>
                    <span className="text-slate-300">→</span>
                    <select
                      className="flex-1 border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-purple-500 focus:border-purple-500 outline-none"
                      value={columnMapping[header] || ''}
                      onChange={e => setColumnMapping(prev => ({ ...prev, [header]: e.target.value || null }))}
                    >
                      <option value="">— Eşleştirilmedi —</option>
                      <option value="flightNumber">Uçuş Numarası</option>
                      <option value="date">Tarih</option>
                      <option value="departureAirport">Kalkış Havalimanı</option>
                      <option value="arrivalAirport">Varış Havalimanı</option>
                      <option value="std">STD (UTC)</option>
                      <option value="atd">ATD (UTC)</option>
                      <option value="delayMinutes">Gecikme (Dakika)</option>
                      <option value="delayCode">Gecikme Kodu</option>
                      <option value="delayDescription">Gecikme Açıklaması</option>
                      <option value="acType">Uçak Tipi</option>
                      <option value="registration">Uçak Tescil</option>
                    </select>
                  </div>
                ))}
              </div>
              <div className="mt-6 flex justify-end gap-3">
                <button onClick={() => setShowColumnMapper(false)} className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg transition-colors">İptal</button>
                <button
                  onClick={() => processData(excelHeaders, excelRows, columnMapping)}
                  className="px-6 py-2 text-sm bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors font-medium shadow-lg shadow-purple-600/25"
                >
                  Verileri Yükle
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="text-center max-w-lg w-full">
          <div className="mb-8">
            <div className="w-20 h-20 mx-auto bg-gradient-to-br from-purple-500 to-indigo-700 rounded-2xl flex items-center justify-center shadow-xl shadow-purple-600/30 mb-6">
              <Layers className="w-10 h-10 text-white" />
            </div>
            <h2 className="text-2xl font-black text-slate-800 mb-2">Kapsamlı Gecikme Analizi</h2>
            <p className="text-sm text-slate-500">
              Tüm gecikme kodlarını dakika bazında analiz edin — kod ve vardiya görünümü
            </p>
          </div>

          <div
            className={`upload-box rounded-2xl p-12 text-center transition-all cursor-pointer ${isDragging ? 'active border-purple-500 bg-purple-50 scale-[1.02]' : 'border-slate-300 hover:border-purple-400'}`}
            onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
          >
            <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
            <Upload className={`w-12 h-12 mx-auto mb-4 transition-colors ${isDragging ? 'text-purple-500' : 'text-slate-400'}`} />
            <p className="text-sm font-semibold text-slate-700 mb-1">
              {isDragging ? 'Dosyayı bırakın...' : 'Excel dosyanızı sürükleyin veya tıklayın'}
            </p>
            <p className="text-xs text-slate-400">.xlsx, .xls, .csv formatları desteklenir</p>
          </div>

          <div className="mt-8 bg-slate-50 rounded-xl p-5 border border-slate-200 text-left">
            <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-3">📌 Ne Analiz Edilir?</h4>
            <div className="space-y-1.5 text-xs text-slate-500">
              <div className="flex items-center gap-2"><span className="w-1.5 h-1.5 bg-purple-500 rounded-full" /><span>Tüm gecikme kodları (ekip, teknik, hava, yolcu...)</span></div>
              <div className="flex items-center gap-2"><span className="w-1.5 h-1.5 bg-purple-500 rounded-full" /><span>Her kodun 1dk, 2dk, 3dk... dakika dağılımı</span></div>
              <div className="flex items-center gap-2"><span className="w-1.5 h-1.5 bg-purple-500 rounded-full" /><span>Early/Late/Night vardiya bazlı dağılım</span></div>
              <div className="flex items-center gap-2"><span className="w-1.5 h-1.5 bg-purple-500 rounded-full" /><span>Sadece ≥1dk gecikmeye sahip uçuşlar dahil edilir</span></div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ========== STAT SUMMARY ==========
  const totalDelayed = filtered.length;
  const totalMins = filtered.reduce((s, r) => s + r.delayMinutes, 0);
  const avgMins = totalDelayed > 0 ? Math.round(totalMins / totalDelayed) : 0;
  const maxMins = totalDelayed > 0 ? Math.max(...filtered.map(r => r.delayMinutes)) : 0;
  const uniqueCodes = new Set(filtered.map(r => r.delayCode)).size;

  // ========== RENDER GROUP (shared for code/shift) ==========
  const renderMinuteDistribution = (
    groupKey: string,
    minutesList: number[],
    barColor: string
  ) => {
    const minuteMap = buildMinuteMap(minutesList);
    const sortedMinutes = Object.keys(minuteMap).map(Number).sort((a, b) => a - b);
    if (sortedMinutes.length === 0) return <p className="text-xs text-slate-400 py-4 text-center">Veri yok</p>;
    const maxCount = Math.max(...Object.values(minuteMap));

    return (
      <div className="space-y-0.5 max-h-[320px] overflow-y-auto custom-scroll pr-1">
        {sortedMinutes.map(min => {
          const key = `${groupKey}|${min}`;
          const isExpanded = expandedKey === key;
          const matchingFlights = filtered.filter(f =>
            f.delayMinutes === min &&
            (groupKey.startsWith('shift_')
              ? f.shift === groupKey.replace('shift_', '')
              : f.delayCode === groupKey)
          );

          return (
            <div key={min}>
              <MinuteBar
                minute={min}
                count={minuteMap[min]}
                maxCount={maxCount}
                barColor={barColor}
                onClick={() => setExpandedKey(isExpanded ? null : key)}
                expanded={isExpanded}
              />
              {isExpanded && matchingFlights.length > 0 && (
                <div className="ml-12 mr-2 mb-1 bg-slate-50 rounded-lg border border-slate-200 overflow-hidden">
                  <table className="w-full text-[10px]">
                    <thead>
                      <tr className="bg-slate-100 text-slate-500 font-bold">
                        <th className="px-2 py-1 text-left">Uçuş</th>
                        <th className="px-2 py-1 text-left">Tarih</th>
                        <th className="px-2 py-1 text-left">Rota</th>
                        <th className="px-2 py-1 text-left">Kod</th>
                        <th className="px-2 py-1 text-left">Vardiya</th>
                      </tr>
                    </thead>
                    <tbody>
                      {matchingFlights.map(f => (
                        <tr key={f.id} className="border-t border-slate-100 hover:bg-white">
                          <td className="px-2 py-1 font-mono font-bold text-slate-800">{f.flightNumber}</td>
                          <td className="px-2 py-1 text-slate-500">{f.date}</td>
                          <td className="px-2 py-1 font-mono text-slate-600">{f.departureAirport}→{f.arrivalAirport}</td>
                          <td className="px-2 py-1 font-mono font-bold text-purple-700">{f.delayCode || '—'}</td>
                          <td className="px-2 py-1">
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              f.shift === 'EARLY' ? 'bg-amber-100 text-amber-800' :
                              f.shift === 'LATE' ? 'bg-orange-100 text-orange-800' :
                              'bg-indigo-100 text-indigo-800'
                            }`}>{SHIFT_LABELS[f.shift]}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  // ========== MAIN RENDER ==========
  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* HEADER */}
      <div className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-gradient-to-br from-purple-500 to-indigo-700 rounded-lg flex items-center justify-center">
              <Layers className="w-4 h-4 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-slate-800">Kapsamlı Gecikme Analizi</h1>
              <p className="text-[10px] text-slate-400">{fileName} • {records.length} gecikme kaydı</p>
            </div>
          </div>

          {/* View Toggle */}
          <div className="flex bg-slate-100 rounded-lg p-0.5 ml-4">
            {([
              { key: 'byCode', label: 'Kod Bazlı', icon: FileSpreadsheet },
              { key: 'byShift', label: 'Vardiya Bazlı', icon: Clock },
            ] as { key: ViewMode; label: string; icon: React.ElementType }[]).map(tab => (
              <button
                key={tab.key}
                onClick={() => setViewMode(tab.key)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all ${viewMode === tab.key ? 'bg-white text-purple-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
              >
                <tab.icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={() => { setIsLoaded(false); setRecords([]); setFileName(''); }}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-slate-300 text-slate-600 rounded-lg hover:bg-slate-50 transition-colors"
        >
          <Upload className="w-3.5 h-3.5" />
          Yeni Dosya
        </button>
      </div>

      {/* CONTENT */}
      <div className="flex-1 overflow-auto custom-scroll p-6 space-y-6">

        {/* KPI CARDS */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { icon: Activity, label: 'Toplam Gecikmeli Uçuş', value: totalDelayed, color: 'bg-purple-500', textColor: 'text-purple-600' },
            { icon: BarChart3, label: 'Farklı Gecikme Kodu', value: uniqueCodes, color: 'bg-indigo-500', textColor: 'text-indigo-600' },
            { icon: TrendingUp, label: 'Ortalama Gecikme', value: `${avgMins}dk`, color: 'bg-amber-500', textColor: 'text-amber-600' },
            { icon: AlertCircle, label: 'Maks. Gecikme', value: `${maxMins}dk`, color: 'bg-red-500', textColor: 'text-red-600' },
          ].map(card => (
            <div key={card.label} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:shadow-lg transition-all duration-300 group relative overflow-hidden">
              <div className={`absolute top-0 right-0 w-24 h-24 rounded-full ${card.color} opacity-5 -translate-y-8 translate-x-8 group-hover:scale-150 transition-transform duration-500`} />
              <div className={`w-11 h-11 rounded-xl ${card.color} bg-opacity-10 flex items-center justify-center mb-3`}>
                <card.icon className={`w-5 h-5 ${card.textColor}`} />
              </div>
              <div className="text-2xl font-black text-slate-800 tracking-tight">{card.value}</div>
              <div className="text-xs text-slate-500 font-medium mt-1">{card.label}</div>
            </div>
          ))}
        </div>

        {/* FILTERS */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center gap-4 shadow-sm">
          <div className="flex items-center gap-2 flex-1">
            <Search className="w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Gecikme kodu, uçuş numarası veya açıklama ara..."
              className="flex-1 text-sm border-none outline-none bg-transparent placeholder-slate-400"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="hover:bg-slate-100 rounded p-1">
                <X className="w-3.5 h-3.5 text-slate-400" />
              </button>
            )}
          </div>
          <div className="h-6 w-px bg-slate-200" />
          <div className="flex items-center gap-1">
            <Filter className="w-3.5 h-3.5 text-slate-400 mr-1" />
            {(['ALL', 'EARLY', 'LATE', 'NIGHT'] as const).map(s => (
              <button
                key={s}
                onClick={() => setShiftFilter(s)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-all ${shiftFilter === s ? 'bg-purple-600 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100'}`}
              >
                {s === 'ALL' ? 'Tümü' : SHIFT_LABELS[s]}
              </button>
            ))}
          </div>
          <div className="h-6 w-px bg-slate-200" />
          <span className="text-xs font-medium text-slate-500">{totalDelayed} gecikme</span>
        </div>

        {/* ===== BY CODE VIEW ===== */}
        {viewMode === 'byCode' && (
          <div className="space-y-4">
            {byCodeGroups.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-16 text-center text-slate-400">
                <Layers className="w-10 h-10 mx-auto mb-3 opacity-30" />
                <p className="text-sm font-medium">Filtrelere uygun gecikme bulunamadı</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                {byCodeGroups.map(group => {
                  const minuteMap = buildMinuteMap(group.minutes);
                  const sortedMins = Object.keys(minuteMap).map(Number).sort((a, b) => a - b);
                  const minDelay = sortedMins[0] ?? 0;
                  const maxDelay = sortedMins[sortedMins.length - 1] ?? 0;
                  const avgDelay = group.minutes.length > 0 ? Math.round(group.minutes.reduce((a, b) => a + b, 0) / group.minutes.length) : 0;

                  return (
                    <div key={group.code} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                      {/* Card header */}
                      <div className="bg-gradient-to-r from-purple-600 to-indigo-600 p-4 text-white">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-2xl font-black tracking-tight font-mono">{group.code || 'N/A'}</span>
                          <span className="text-xs bg-white/20 px-2 py-0.5 rounded-full font-medium">
                            {group.flights.length} uçuş
                          </span>
                        </div>
                        <p className="text-xs text-purple-200 truncate" title={group.desc}>{group.desc || '—'}</p>
                        <div className="grid grid-cols-3 gap-2 mt-3">
                          <div className="bg-white/10 rounded-lg p-2 text-center">
                            <div className="text-sm font-black">{minDelay}dk</div>
                            <div className="text-[9px] opacity-70">Min</div>
                          </div>
                          <div className="bg-white/10 rounded-lg p-2 text-center">
                            <div className="text-sm font-black">{avgDelay}dk</div>
                            <div className="text-[9px] opacity-70">Ort.</div>
                          </div>
                          <div className="bg-white/10 rounded-lg p-2 text-center">
                            <div className="text-sm font-black">{maxDelay}dk</div>
                            <div className="text-[9px] opacity-70">Maks</div>
                          </div>
                        </div>
                      </div>

                      {/* Minute distribution */}
                      <div className="p-4">
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Dakika Dağılımı</h4>
                          <span className="text-[10px] text-slate-400">{sortedMins.length} farklı süre</span>
                        </div>
                        {renderMinuteDistribution(group.code, group.minutes, '#7c3aed')}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ===== BY SHIFT VIEW ===== */}
        {viewMode === 'byShift' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {byShiftGroups.map(({ shift, flights, minutes }) => {
              const colors = SHIFT_COLORS[shift];
              const minuteMap = buildMinuteMap(minutes);
              const sortedMins = Object.keys(minuteMap).map(Number).sort((a, b) => a - b);
              const minDelay = sortedMins[0] ?? 0;
              const maxDelay = sortedMins[sortedMins.length - 1] ?? 0;
              const avgDelay = minutes.length > 0 ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : 0;

              // Unique codes in this shift
              const shiftCodes = [...new Set(flights.map(f => f.delayCode))].filter(Boolean);

              return (
                <div key={shift} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  {/* Header */}
                  <div className={`p-5 ${
                    shift === 'EARLY' ? 'bg-gradient-to-r from-amber-500 to-orange-500' :
                    shift === 'LATE' ? 'bg-gradient-to-r from-orange-500 to-red-500' :
                    'bg-gradient-to-r from-indigo-600 to-purple-600'
                  } text-white`}>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-lg font-black">{SHIFT_LABELS[shift]} Vardiya</h3>
                      <span className="text-xs font-mono bg-white/20 px-2 py-0.5 rounded">
                        {shift === 'EARLY' ? '07:01–15:00' : shift === 'LATE' ? '15:01–23:00' : '23:01–07:00'} UTC
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 mt-2">
                      <div className="bg-white/10 rounded-lg p-2 text-center">
                        <div className="text-xl font-black">{flights.length}</div>
                        <div className="text-[9px] opacity-70">Gecikme</div>
                      </div>
                      <div className="bg-white/10 rounded-lg p-2 text-center">
                        <div className="text-xl font-black">{shiftCodes.length}</div>
                        <div className="text-[9px] opacity-70">Farklı Kod</div>
                      </div>
                      <div className="bg-white/10 rounded-lg p-2 text-center">
                        <div className="text-xl font-black">{avgDelay}dk</div>
                        <div className="text-[9px] opacity-70">Ort. Gecikme</div>
                      </div>
                    </div>
                    {/* Min/Max row */}
                    <div className="flex gap-3 mt-2">
                      <div className="bg-white/10 rounded px-3 py-1 flex-1 text-center">
                        <span className="text-[9px] opacity-70 mr-1">Min:</span>
                        <span className="text-xs font-bold">{minDelay}dk</span>
                      </div>
                      <div className="bg-white/10 rounded px-3 py-1 flex-1 text-center">
                        <span className="text-[9px] opacity-70 mr-1">Maks:</span>
                        <span className="text-xs font-bold">{maxDelay}dk</span>
                      </div>
                    </div>
                  </div>

                  {/* Minute Distribution */}
                  <div className="p-4">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Dakika Bazlı Dağılım</h4>
                      <span className="text-[10px] text-slate-400">{sortedMins.length} farklı süre</span>
                    </div>
                    {flights.length === 0 ? (
                      <p className="text-xs text-slate-400 text-center py-6">Bu vardiyada gecikme yok</p>
                    ) : (
                      renderMinuteDistribution(`shift_${shift}`, minutes, colors.bar)
                    )}
                  </div>

                  {/* Delay code summary for this shift */}
                  {shiftCodes.length > 0 && (
                    <div className="px-4 pb-4">
                      <div className="border-t border-slate-100 pt-3">
                        <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-2">Gecikme Kodları</h4>
                        <div className="flex flex-wrap gap-1.5">
                          {shiftCodes.map(code => {
                            const count = flights.filter(f => f.delayCode === code).length;
                            return (
                              <span key={code} className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${colors.light} ${colors.border} ${colors.text}`}>
                                {code} <span className="font-normal opacity-70">×{count}</span>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
