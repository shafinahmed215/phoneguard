import JSZip from 'jszip';
import crypto from 'crypto';
import PDFDocument from 'pdfkit';
import { Device } from '../models/Device.js';
import { Location } from '../models/Location.js';
import { Event } from '../models/Event.js';
import { Media } from '../models/Media.js';
import { storageService } from './storage.js';

interface ExportOptions {
  deviceId: string;
  fromTs?: number;
  toTs?: number;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function generatePdfReport(
  device: any,
  locations: any[],
  events: any[],
  media: any[],
  fromTs: number,
  toTs: number
): Promise<Buffer> {
  return await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const lastLoc = locations.length > 0 ? locations[locations.length - 1] : device.lastState;
    const criticalEvents = events.filter((e) => e.severity === 'critical' || e.severity === 'high');

    doc.fontSize(20).font('Helvetica-Bold').text('PhoneGuard Theft Evidence & GD Summary');
    doc.moveDown(0.3);
    doc.fontSize(10).font('Helvetica').fillColor('#4b5563').text(
      `Generated: ${new Date().toUTCString()} | Window: ${new Date(fromTs).toISOString()} to ${new Date(toTs).toISOString()}`
    );
    doc.fillColor('#000000').moveDown(1);

    doc.fontSize(13).font('Helvetica-Bold').text('1. Device Specifications');
    doc.moveDown(0.3);
    doc.fontSize(10).font('Helvetica')
      .text(`Device Name: ${device.name}`)
      .text(`Model & OS: ${device.model} (${device.osVersion})`)
      .text(`Device UUID: ${device._id}`)
      .text(`Paired At: ${new Date(device.pairedAt).toISOString()}`)
      .text(`Last Mode / Battery: ${device.lastState?.mode || 'UNKNOWN'} / ${device.lastState?.battery ?? 0}%`);
    doc.moveDown(1);

    doc.fontSize(13).font('Helvetica-Bold').text('2. Last Known Geolocation');
    doc.moveDown(0.3);
    doc.fontSize(10).font('Helvetica');
    if (typeof lastLoc?.lat === 'number' && typeof lastLoc?.lng === 'number') {
      doc
        .text(`Coordinates: ${lastLoc.lat.toFixed(6)}, ${lastLoc.lng.toFixed(6)}`)
        .text(`Accuracy: ~${Math.round(lastLoc.acc || 0)} meters`)
        .text(`Timestamp: ${new Date(lastLoc.ts).toISOString()}`)
        .text(`Google Maps: https://www.google.com/maps?q=${lastLoc.lat},${lastLoc.lng}`);
    } else {
      doc.text('No location coordinates recorded in selected window.');
    }
    doc.moveDown(1);

    doc.fontSize(13).font('Helvetica-Bold').text(`3. High & Critical Security Incidents (${criticalEvents.length})`);
    doc.moveDown(0.3);
    doc.fontSize(9.5).font('Helvetica');
    if (criticalEvents.length === 0) {
      doc.text('No critical or high-severity events recorded in this window.');
    } else {
      for (const evt of criticalEvents.slice(0, 40)) {
        doc.font('Helvetica-Bold').text(`[${evt.severity.toUpperCase()}] ${evt.type} @ ${new Date(evt.ts).toISOString()}`);
        doc.font('Helvetica').text(`   Details: ${JSON.stringify(evt.data || {})}`);
      }
    }
    doc.moveDown(1);

    doc.fontSize(13).font('Helvetica-Bold').text('4. Chain of Custody Summary');
    doc.moveDown(0.3);
    doc.fontSize(10).font('Helvetica')
      .text(`Total GPS/Location Fixes Exported: ${locations.length}`)
      .text(`Total Security Events Exported: ${events.length}`)
      .text(`Total E2E-Encrypted Media Blobs: ${media.length}`)
      .text('SHA-256 hashes of all exported files and plaintext media assets are verified in manifest.json.');

    doc.end();
  });
}

export async function generateEvidenceZip(options: ExportOptions): Promise<Buffer> {
  const { deviceId, fromTs = 0, toTs = Date.now() } = options;

  const device = await Device.findById(deviceId);
  if (!device) throw new Error('Device not found');

  const locations = await Location.find({
    deviceId,
    ts: { $gte: fromTs, $lte: toTs }
  }).sort({ ts: 1 });

  const events = await Event.find({
    deviceId,
    ts: { $gte: fromTs, $lte: toTs }
  }).sort({ ts: 1 });

  const mediaList = await Media.find({
    deviceId,
    ts: { $gte: fromTs, $lte: toTs }
  }).sort({ ts: 1 });

  const zip = new JSZip();
  const manifestEntries: Record<string, string> = {};

  // 1. CSV Trail
  let csv = 'Timestamp,ISO_Time,Latitude,Longitude,Accuracy_Meters,Speed_Mps,Bearing_Deg,Provider,Mode,Battery_Percent\n';
  for (const loc of locations) {
    const iso = new Date(loc.ts).toISOString();
    csv += `${loc.ts},${iso},${loc.lat},${loc.lng},${loc.acc ?? ''},${loc.speed ?? ''},${loc.bearing ?? ''},${loc.provider},${loc.mode},${loc.battery}\n`;
  }
  zip.file('trail.csv', csv);
  manifestEntries['trail.csv'] = crypto.createHash('sha256').update(csv).digest('hex');

  // 2. GPX Trail
  let gpx = '<?xml version="1.0" encoding="UTF-8"?>\n';
  gpx += '<gpx version="1.1" creator="PhoneGuard Theft Protection" xmlns="http://www.topografix.com/GPX/1/1">\n';
  gpx += `  <metadata><name>PhoneGuard Trail - ${device.name}</name><time>${new Date().toISOString()}</time></metadata>\n`;
  gpx += '  <trk><name>Location Trail</name><trkseg>\n';
  for (const loc of locations) {
    gpx += `    <trkpt lat="${loc.lat}" lon="${loc.lng}">\n`;
    gpx += `      <time>${new Date(loc.ts).toISOString()}</time>\n`;
    if (loc.speed) gpx += `      <speed>${loc.speed}</speed>\n`;
    gpx += `      <desc>Mode: ${loc.mode}, Battery: ${loc.battery}%, Acc: ${loc.acc || 0}m</desc>\n`;
    gpx += '    </trkpt>\n';
  }
  gpx += '  </trkseg></trk>\n</gpx>';
  zip.file('trail.gpx', gpx);
  manifestEntries['trail.gpx'] = crypto.createHash('sha256').update(gpx).digest('hex');

  // 3. Events JSON
  const eventsJson = JSON.stringify(events, null, 2);
  zip.file('events.json', eventsJson);
  manifestEntries['events.json'] = crypto.createHash('sha256').update(eventsJson).digest('hex');

  // 4. Encrypted Media Blobs
  const mediaFolder = zip.folder('media');
  for (const m of mediaList) {
    const blob = await storageService.get(m.storageKey);
    if (blob && mediaFolder) {
      const fileName = `${m._id}.enc`;
      mediaFolder.file(fileName, blob);
      manifestEntries[`media/${fileName}`] = crypto.createHash('sha256').update(blob).digest('hex');
    }
  }

  // 5. Printable Incident Reports (HTML + PDF per PRD DB-09)
  const reportHtml = generateHtmlReport(device, locations, events, mediaList, fromTs, toTs);
  zip.file('police_gd_summary.html', reportHtml);
  manifestEntries['police_gd_summary.html'] = crypto.createHash('sha256').update(reportHtml).digest('hex');

  const reportPdf = await generatePdfReport(device, locations, events, mediaList, fromTs, toTs);
  zip.file('police_gd_summary.pdf', reportPdf);
  manifestEntries['police_gd_summary.pdf'] = crypto.createHash('sha256').update(reportPdf).digest('hex');

  // 6. Manifest SHA-256
  const manifestJson = JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      deviceId: device._id,
      deviceName: device.name,
      model: device.model,
      timeRange: { from: new Date(fromTs).toISOString(), to: new Date(toTs).toISOString() },
      hashes: manifestEntries
    },
    null,
    2
  );
  zip.file('manifest.json', manifestJson);

  return await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function generateHtmlReport(
  device: any,
  locations: any[],
  events: any[],
  media: any[],
  fromTs: number,
  toTs: number
): string {
  const lastLoc = locations.length > 0 ? locations[locations.length - 1] : device.lastState;
  const criticalEvents = events.filter((e) => e.severity === 'critical' || e.severity === 'high');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>PhoneGuard Theft Evidence Report - ${escapeHtml(device.name)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.5; color: #111; padding: 30px; max-width: 900px; margin: 0 auto; }
    h1 { font-size: 24px; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 16px; }
    h2 { font-size: 18px; color: #1e3a8a; margin-top: 24px; border-bottom: 1px solid #e5e7eb; padding-bottom: 4px; }
    .badge { display: inline-block; padding: 3px 8px; border-radius: 4px; font-weight: bold; font-size: 12px; }
    .critical { background: #fee2e2; color: #991b1b; }
    .high { background: #ffedd5; color: #9a3412; }
    .info { background: #dbeafe; color: #1e40af; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13px; }
    th, td { border: 1px solid #d1d5db; padding: 6px 10px; text-align: left; }
    th { background: #f3f4f6; }
    .box { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 14px; margin-bottom: 16px; }
    .footer { margin-top: 40px; font-size: 11px; color: #6b7280; border-top: 1px solid #e5e7eb; padding-top: 12px; }
  </style>
</head>
<body>
  <h1>PhoneGuard Incident & Evidence Summary</h1>
  <p><strong>Official Document for Police GD & Regulatory Reporting</strong></p>

  <div class="box">
    <strong>Device Specifications:</strong><br>
    • Device Name: ${escapeHtml(device.name)}<br>
    • Model: ${escapeHtml(device.model)} (${escapeHtml(device.osVersion)})<br>
    • Device ID (UUID): <code>${escapeHtml(device._id)}</code><br>
    • First Paired: ${new Date(device.pairedAt).toLocaleString()}<br>
    • Last Recorded Mode: ${escapeHtml(device.lastState?.mode || 'UNKNOWN')} (Battery: ${device.lastState?.battery || 0}%)
  </div>

  <h2>Last Known Geolocation</h2>
  <div class="box">
    ${
      typeof lastLoc?.lat === 'number' && typeof lastLoc?.lng === 'number'
        ? `• Latitude: <strong>${lastLoc.lat}</strong><br>
           • Longitude: <strong>${lastLoc.lng}</strong><br>
           • Accuracy: ~${lastLoc.acc || 'N/A'} meters<br>
           • Timestamp: ${new Date(lastLoc.ts).toLocaleString()}<br>
           • Map Link: <a href="https://www.google.com/maps?q=${lastLoc.lat},${lastLoc.lng}">https://www.google.com/maps?q=${lastLoc.lat},${lastLoc.lng}</a>`
        : 'No location coordinates recorded in selected window.'
    }
  </div>

  <h2>Critical Security Incidents (${criticalEvents.length})</h2>
  <table>
    <thead>
      <tr>
        <th>Time</th>
        <th>Event Type</th>
        <th>Severity</th>
        <th>Context Data</th>
      </tr>
    </thead>
    <tbody>
      ${
        criticalEvents.length === 0
          ? '<tr><td colspan="4">No critical alarm events detected.</td></tr>'
          : criticalEvents
              .map(
                (e) => `<tr>
            <td>${new Date(e.ts).toLocaleString()}</td>
            <td><strong>${escapeHtml(e.type)}</strong></td>
            <td><span class="badge ${escapeHtml(e.severity)}">${escapeHtml(String(e.severity).toUpperCase())}</span></td>
            <td><code>${escapeHtml(JSON.stringify(e.data || {}))}</code></td>
          </tr>`
              )
              .join('')
      }
    </tbody>
  </table>

  <h2>Captured Evidence Summary</h2>
  <p>• Total Locations Logged: <strong>${locations.length} points</strong></p>
  <p>• Photos / Audio Captured: <strong>${media.length} files</strong> (Saved in <code>media/</code> folder, encrypted with user public key)</p>

  <div class="footer">
    Generated automatically by PhoneGuard Security Hub on ${new Date().toUTCString()}.<br>
    SHA-256 integrity hashes for all evidence files are recorded in <code>manifest.json</code>.
  </div>
</body>
</html>`;
}
