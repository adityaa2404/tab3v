export function GET() {
  return new Response(null, {
    status: 307,
    headers: { Location: '/tablet/index.html', 'Cache-Control': 'no-store' },
  });
}
