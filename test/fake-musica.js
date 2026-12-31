// Fontes musicais de mentira, no formato do contrato.
export const LETRA = 'A rua dorme cedo\nE eu acordo tarde\nA chuva lava o muro da cidade\n\nRefrão\nLiga a luz da sala\nQue eu já vou chegar';
export const criar = () => ({
  candidatas: async (q) => [{ title: 'Rua Molhada', artist: 'Os Exemplos', album: 'Primeiro', year: 1994, duration: 203 }, { title: `${q} 2`, artist: 'Outra', album: '', year: null, duration: 0 }],
  referencia: async ({ title, artist }) => (/falha/i.test(title) ? null : { title, artist: artist || 'Os Exemplos', album: 'Primeiro', year: 1994, duration: 203, bpm: 121.8, cover: '', links: { deezer: 'https://www.deezer.com/track/1', apple: 'javascript:alert(1)' }, confidence: 0.95, sources: [{ name: 'Deezer', url: 'https://www.deezer.com/track/1' }] }),
  letra: async (r) => (r.title === 'Rua Molhada' ? { plain: LETRA, synced: LETRA.split('\n').map((l, i) => `[00:${String(10 + i * 4).padStart(2, '0')}.00] ${l}`).join('\n'), source: { name: 'LRCLIB', url: 'https://lrclib.net/api/get/1' } } : null),
  materiais: async () => [{ kind: 'tablatura', instrument: 'guitarra', title: 'Tablatura de guitarra', url: 'https://example.com/tab', source: 'Example', tuning: 'E A D G B E', difficulty: 2 }, { kind: 'cifra', instrument: 'x', title: 'Endereço ruim', url: 'http://10.0.0.1/' }],
});
