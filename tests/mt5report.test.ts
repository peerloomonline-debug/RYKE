import { describe, expect, it } from 'vitest';
import { csvRows, decodeReport, htmlRows, parseReportFile, parseReportRows, parseTime, plainNumber } from '../src/lib/mt5report';

const HEAD = ['Time', 'Position', 'Symbol', 'Type', 'Volume', 'Price', 'S / L', 'T / P', 'Time', 'Price', 'Commission', 'Swap', 'Profit'];
const row = (o: Partial<Record<string, string>> = {}) => {
  const d = { open: '2026.12.01 09:00:00', pos: '1001', sym: 'XAUUSDm', type: 'buy', vol: '0.10', p1: '2 400.00', sl: '2 395.00', tp: '2 410.00', close: '2026.12.01 10:30:00', p2: '2 410.00', com: '-0.70', swap: '-0.20', profit: '100.00', ...o };
  return [d.open, d.pos, d.sym, d.type, d.vol, d.p1, d.sl, d.tp, d.close, d.p2, d.com, d.swap, d.profit];
};

describe('number and time reading', () => {
  it('reads MetaTrader and spreadsheet number styles without floating point', () => {
    expect(plainNumber('1 234.56')).toBe('1234.56');
    expect(plainNumber('1,234.56')).toBe('1234.56');
    expect(plainNumber('1.234,56')).toBe('1234.56');
    expect(plainNumber('12,5')).toBe('12.5');
    expect(plainNumber('-0.70')).toBe('-0.7');
    expect(plainNumber('0.1')).toBe('0.1');
    expect(plainNumber('')).toBeNull();
    expect(plainNumber('abc')).toBeNull();
    expect(plainNumber('1e5')).toBeNull();
  });
  it('turns server time into UTC using the chosen offset and rejects nonsense', () => {
    expect(parseTime('2026.12.01 09:00:00', 0)).toBe('2026-12-01T09:00:00.000Z');
    expect(parseTime('2026.12.01 09:00:00', 2)).toBe('2026-12-01T07:00:00.000Z');
    expect(parseTime('2026-12-01 09:00', -5.5)).toBe('2026-12-01T14:30:00.000Z');
    expect(parseTime('2026.13.01 09:00:00', 0)).toBeNull();
    expect(parseTime('', 0)).toBeNull();
  });
});

describe('closed positions table', () => {
  it('maps a winning long with charges as positive costs and an exact take-profit exit', () => {
    const r = parseReportRows([HEAD, row()]);
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]).toMatchObject({ externalId: '1001', symbol: 'XAUUSD', direction: 'buy', entry: '2400', quantity: '0.1', stop: '2395', target: '2410', status: 'open' });
    expect(r.trades[0].closures[0]).toMatchObject({ externalId: 'report-1001', exitPrice: '2410', gross: '100', commission: '0.7', swap: '0.2', method: 'take_profit', closedAt: '2026-12-01T10:30:00.000Z' });
    expect(r.net).toBe('99.1'); // 100 - 0.70 - 0.20
  });
  it('reports the net exactly, without float drift', () => {
    const r = parseReportRows([HEAD, row({ pos: '1', profit: '0.10', com: '0', swap: '0' }), row({ pos: '2', profit: '0.20', com: '0', swap: '0' })]);
    expect(r.net).toBe('0.3');
  });
  it('treats a short, a stop exit and a rebate correctly', () => {
    const r = parseReportRows([HEAD, row({ type: 'sell', p1: '2400', sl: '2405', tp: '2390', p2: '2405', profit: '-50', com: '0.5', swap: '0' })]);
    expect(r.trades[0]).toMatchObject({ direction: 'sell', stop: '2405', target: '2390' });
    expect(r.trades[0].closures[0]).toMatchObject({ method: 'stop_loss', commission: '0', swap: '-0.5', gross: '-50' });
  });
  it('drops a stop or target on the wrong side of the entry instead of letting the database reject the trade', () => {
    const r = parseReportRows([HEAD, row({ sl: '2410', tp: '2390', p2: '2401' })]);
    expect(r.trades[0]).toMatchObject({ stop: null, target: null });
    expect(r.trades[0].closures[0].method).toBe('manual');
  });
  it('leaves blank or zero stops empty', () => {
    const r = parseReportRows([HEAD, row({ sl: '0.00', tp: '' })]);
    expect(r.trades[0]).toMatchObject({ stop: null, target: null });
  });
  it('rejects bad rows with a reason and keeps the good ones', () => {
    const r = parseReportRows([HEAD, row(), row({ pos: '2', type: 'balance' }), row({ pos: '3', close: '2026.11.30 10:00:00' }), row({ pos: '4', vol: '0' }), row({ pos: '5', open: 'soon' }), row({ pos: '1001' }), ['Total', '', '', '', '', '', '', '', '', '', '', '', '99.10']]);
    expect(r.trades.map((t) => t.externalId)).toEqual(['1001']);
    expect(r.rejected.map((x) => x.position)).toEqual(['2', '3', '4', '5', '1001']);
  });
  it('finds the table by its header wherever it sits, with extra columns and other tables around it', () => {
    const wide = [...HEAD.slice(0, 4), 'Comment', ...HEAD.slice(4)];
    const r = parseReportRows([['Trade History Report'], ['Account:', '43329653'], wide, [...row().slice(0, 4), 'x', ...row().slice(4)], ['Orders'], ['Open Time', 'Order', 'Symbol']]);
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0].entry).toBe('2400');
  });
  it('refuses a file without a closed positions table, and an open-positions table', () => {
    expect(() => parseReportRows([['Balance', '1000']])).toThrow(/No closed positions table/);
    const open = ['Time', 'Position', 'Symbol', 'Type', 'Volume', 'Price', 'S / L', 'T / P', 'Market Price', 'Swap', 'Profit'];
    expect(() => parseReportRows([open])).toThrow(/No closed positions table/);
  });
  it('applies the server time offset to both times', () => {
    const r = parseReportRows([HEAD, row()], 3);
    expect(r.trades[0].openedAt).toBe('2026-12-01T06:00:00.000Z');
    expect(r.firstClose).toBe('2026-12-01T07:30:00.000Z');
  });
});

describe('files', () => {
  const html = (cells: string[][], span = false) => `<html><body><table>${cells.map((r) => `<tr>${r.map((c) => `<td${span && c === 'Volume' ? ' colspan="2"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</table></body></html>`;
  const utf16 = (s: string) => { const b = new Uint8Array(2 + s.length * 2); b[0] = 0xff; b[1] = 0xfe; for (let i = 0; i < s.length; i++) { b[2 + i * 2] = s.charCodeAt(i) & 255; b[3 + i * 2] = s.charCodeAt(i) >> 8; } return b; };
  it('decodes UTF-16 reports and strips markup and non-breaking spaces', () => {
    const bytes = utf16(html([HEAD, row({ p1: '2&nbsp;400.00', p2: '2&nbsp;410.00' })]));
    expect(decodeReport(bytes)).toContain('<table>');
    const r = parseReportFile(bytes);
    expect(r.trades[0]).toMatchObject({ entry: '2400', symbol: 'XAUUSD' });
  });
  it('reads a layout where the header spans columns the data rows do not', () => {
    const text = html([HEAD, row()], true);
    const r = parseReportFile(new TextEncoder().encode(text));
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0].closures[0].gross).toBe('100');
  });
  it('reads CSV with quotes and semicolons', () => {
    const csv = [HEAD.join(';'), row({ p1: '2400,00', p2: '2410,00', profit: '100,00', com: '-0,70', swap: '-0,20' }).join(';')].join('\r\n');
    const r = parseReportFile(new TextEncoder().encode(csv));
    expect(r.trades[0]).toMatchObject({ entry: '2400', quantity: '0.1' });
    expect(r.net).toBe('99.1');
  });
  it('keeps row cell parsing helpers stable', () => {
    expect(htmlRows('<table><tr><td>a</td><td colspan="2">b</td></tr><tr><td>&amp;</td></tr></table>')).toEqual([['a', 'b', ''], ['&']]);
    expect(csvRows('a,"b,c"\n"d""e",f')).toEqual([['a', 'b,c'], ['d"e', 'f']]);
  });
  it('refuses oversized or unreadable files with a plain message', () => {
    expect(() => parseReportFile(new Uint8Array(9 * 1024 * 1024))).toThrow(/8 MB/);
    expect(() => parseReportFile(new TextEncoder().encode('hello'))).toThrow(/No closed positions table/);
  });
});
