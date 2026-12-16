// Download the public Supabase root over authenticated HTTPS during Docker build.
const { X509Certificate } = require('node:crypto');
const { writeFileSync } = require('node:fs');

async function download() {
  const response = await fetch('https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt', {
    redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error('Supabase CA download failed ' + response.status);
  const cert = new X509Certificate(await response.text());
  if (!cert.ca || !cert.verify(cert.publicKey) || !/supabase/i.test(cert.subject) ||
      Date.parse(cert.validTo) <= Date.now()) throw new Error('Unexpected Supabase CA');
  console.log('Supabase root SHA256', cert.fingerprint256);
  writeFileSync('/app/supabase-ca.crt', cert.toString());
}
download();
