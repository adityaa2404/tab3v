export function GET() {
  const sample = Uint8Array.of(0, 1, 2, 127, 128, 253, 254, 255);
  return new Response(sample, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(sample.length),
      'Cache-Control': 'no-store, no-transform',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
