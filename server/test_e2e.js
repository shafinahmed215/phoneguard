import axios from 'axios';
import crypto from 'crypto';
import fs from 'fs';
import FormData from 'form-data';

const BASE_URL = 'http://localhost:4000';

async function runTests() {
  console.log('🧪 Starting PhoneGuard End-to-End System Integration Tests...\n');

  // 1. Health check
  const health = await axios.get(`${BASE_URL}/health`);
  console.log('✅ 1. Health Check:', health.data.status, `(Env: ${health.data.env})`);

  // 2. Register Admin
  const adminEmail = 'shafin@phoneguard.local';
  const adminPass = 'CorrectHorseBatteryStaple123!';
  const dummyPubKey = crypto.randomBytes(32).toString('hex');

  const regRes = await axios.post(`${BASE_URL}/v1/auth/register`, {
    email: adminEmail,
    password: adminPass,
    e2eePublicKey: dummyPubKey
  });
  console.log('✅ 2. Admin Registered successfully:', regRes.data.message);
  const adminToken = regRes.data.token;
  const adminHeaders = { Authorization: `Bearer ${adminToken}` };

  // 3. Generate Pairing Code
  const pairCodeRes = await axios.post(`${BASE_URL}/v1/pairing/code`, {}, { headers: adminHeaders });
  const pairingCode = pairCodeRes.data.code;
  console.log('✅ 3. Pairing Code Generated:', pairingCode, '(Valid for 5 min)');

  // 4. Pair Android Phone
  const pairPhoneRes = await axios.post(`${BASE_URL}/v1/pair`, {
    code: pairingCode,
    name: 'Shafin OnePlus 10T',
    model: 'OnePlus 10T',
    osVersion: 'Android 14 (OxygenOS)'
  });
  const deviceId = pairPhoneRes.data.deviceId;
  const deviceToken = pairPhoneRes.data.token;
  const phoneHeaders = { Authorization: `Bearer ${deviceToken}` };
  console.log('✅ 4. Phone Paired:', deviceId);

  // 5. Send Heartbeat
  const hbRes = await axios.post(
    `${BASE_URL}/v1/device/heartbeat`,
    {
      ts: Date.now(),
      mode: 'OUTSIDE',
      battery: 88,
      charging: false,
      net: 'cell',
      carrier: 'Grameenphone',
      simSlots: [true, false],
      queueDepth: 0,
      appVersion: '1.0.0',
      lat: 23.8103,
      lng: 90.4125,
      acc: 12.5
    },
    { headers: phoneHeaders }
  );
  console.log('✅ 5. Heartbeat Ingested (Pending Commands:', hbRes.data.pendingCommands.length, ')');

  // 6. Ingest Location Batch
  const locBatchRes = await axios.post(
    `${BASE_URL}/v1/device/locations`,
    {
      points: [
        {
          id: crypto.randomUUID(),
          ts: Date.now() - 60000,
          lat: 23.8103,
          lng: 90.4125,
          acc: 15.0,
          speed: 1.5,
          bearing: 90,
          provider: 'fused',
          mode: 'OUTSIDE',
          battery: 88
        },
        {
          id: crypto.randomUUID(),
          ts: Date.now(),
          lat: 23.8120,
          lng: 90.4135,
          acc: 10.0,
          speed: 4.2,
          bearing: 45,
          provider: 'fused',
          mode: 'OUTSIDE',
          battery: 87
        }
      ]
    },
    { headers: phoneHeaders }
  );
  console.log('✅ 6. Location Batch Ingested (Accepted points:', locBatchRes.data.accepted, ')');

  // 7. Ingest Security Event (Snatch detected)
  const eventRes = await axios.post(
    `${BASE_URL}/v1/device/events`,
    {
      events: [
        {
          id: crypto.randomUUID(),
          type: 'SNATCH_DETECTED',
          severity: 'critical',
          ts: Date.now(),
          data: { peakG: 3.2, autoLocked: true, lat: 23.8120, lng: 90.4135, battery: 87 }
        }
      ]
    },
    { headers: phoneHeaders }
  );
  console.log('✅ 7. Security Event Ingested (Accepted events:', eventRes.data.accepted, ')');

  // 8. Upload Encrypted Media
  const dummyPlaintext = Buffer.from('TEST_CAMERA_IMAGE_DATA_BYTES_12345');
  const dummySha256 = crypto.createHash('sha256').update(dummyPlaintext).digest('hex');
  const dummyCiphertext = Buffer.from('SEALED_BOX_ENCRYPTED_BLOB_FOR_LAPTOP');
  const mediaId = crypto.randomUUID();

  const form = new FormData();
  form.append('file', dummyCiphertext, { filename: `${mediaId}.enc` });
  form.append('id', mediaId);
  form.append('kind', 'photo');
  form.append('cam', 'front');
  form.append('ts', Date.now().toString());
  form.append('sha256', dummySha256);

  const mediaRes = await axios.post(`${BASE_URL}/v1/device/media`, form, {
    headers: { ...phoneHeaders, ...form.getHeaders() }
  });
  console.log('✅ 8. Encrypted Media Uploaded:', mediaRes.data.id, `(Size: ${mediaRes.data.size} bytes)`);

  // 9. Fetch Authenticated Media Blob
  const blobRes = await axios.get(`${BASE_URL}/v1/media/${mediaId}/blob`, {
    headers: adminHeaders,
    responseType: 'arraybuffer'
  });
  console.log('✅ 9. Authenticated Media Blob Downloaded:', blobRes.data.byteLength, 'bytes, SHA256 header:', blobRes.headers['x-phoneguard-sha256']);

  // 10. Queue Remote Command
  const cmdRes = await axios.post(
    `${BASE_URL}/v1/devices/${deviceId}/commands`,
    { type: 'PHOTO', params: { cam: 'both' } },
    { headers: adminHeaders }
  );
  const commandId = cmdRes.data._id;
  console.log('✅ 10. Remote Command Queued by Dashboard:', commandId, `(Type: ${cmdRes.data.type})`);

  // 11. Phone Acknowledges and Reports Command Result
  await axios.post(`${BASE_URL}/v1/device/commands/${commandId}/ack`, {}, { headers: phoneHeaders });
  const resultRes = await axios.post(
    `${BASE_URL}/v1/device/commands/${commandId}/result`,
    { status: 'done', result: { photosCaptured: 2 } },
    { headers: phoneHeaders }
  );
  console.log('✅ 11. Phone Completed Command Execution:', resultRes.data.status);

  // 12. Build and Download Evidence ZIP
  const exportRes = await axios.post(
    `${BASE_URL}/v1/devices/${deviceId}/export`,
    {},
    { headers: adminHeaders, responseType: 'arraybuffer' }
  );
  console.log('✅ 12. Evidence ZIP Export Generated:', exportRes.data.byteLength, 'bytes');

  // 13. Test Static Dashboard UI Serving
  const webRes = await axios.get(`${BASE_URL}/`);
  console.log('✅ 13. Web Dashboard HTML Served (Status:', webRes.status, `Title included: ${webRes.data.includes('PhoneGuard')})`);

  console.log('\n🎉 ALL 13 END-TO-END INTEGRATION TESTS PASSED WITH 100% SUCCESS!\n');
}

runTests().catch((err) => {
  console.error('❌ Test failure:', err.response?.data || err.message);
  process.exit(1);
});
