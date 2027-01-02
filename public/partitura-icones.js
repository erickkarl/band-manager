// Ícones do visualizador, desenhados em traço para combinar com a letra.
const NS = 'http://www.w3.org/2000/svg';
const D = {
  tocar: '!M7 4.5v15l12.5-7.5z', pausar: '!M6.5 5h4v14h-4zM13.5 5h4v14h-4z',
  voltar: 'M15 5l-7 7 7 7', inicio: 'M6 5v14M18 5.5v13L9 12z',
  repetir: 'M17 3l3 3-3 3M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 0 0 4-4v-1',
  a: 'M8 4H5v16h3M11 16.5L14.5 7 18 16.5M12.2 13.5h4.6', b: 'M16 4h3v16h-3M7 7v10h3.6a2.7 2.7 0 0 0 0-5.3H7h3a2.3 2.3 0 0 0 0-4.7z',
  metronomo: 'M9.5 3.5h5L18 20.5H6zM7 15.5h10M12 15.5l5.5-9', contagem: 'M4 8l2-1.5V17M9.5 8.5a2 2 0 1 1 3.4 1.5L9.5 17H13.5M16.5 7h4l-2.6 3.6a3 3 0 1 1-1.6 5.6',
  tom: 'M9 18V6l10-2v12M9 18a2.7 2.4 0 1 1-5.4 0 2.7 2.4 0 0 1 5.4 0zM19 16a2.7 2.4 0 1 1-5.4 0 2.7 2.4 0 0 1 5.4 0z',
  som: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11', ver: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  mais: '!M5 10.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM12 10.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6zM19 10.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z',
  cheia: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', recado: 'M4 5h16v11H10l-4.5 4v-4H4z', fechar: 'M6 6l12 12M18 6L6 18', velocidade: 'M4.5 18a9 9 0 1 1 15 0M12 14l4-5.5', junto: 'M4 5h16v5H4zM4 14h16v5H4z',
  semmim: 'M12 11.5a3.8 3.8 0 1 0 0-7.6 3.8 3.8 0 0 0 0 7.6zM5 20.500c.5-3.800 3.300-6 7-6s6.500 2.200 7 6M4 4l16 16', imprimir: 'M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z', corrigir: 'M4 20l1-4.500L15.500 5l3.500 3.500L8.500 19zM13.500 7l3.500 3.500', baixar: 'M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14', teclado_: 'M3 7h18v10H3zM7 10.500h.01M12 10.500h.01M17 10.500h.01M8 14h8',
  braco: 'M3 7h18M3 12h18M3 17h18M8 5v14M14 5v14M20 5v14', faixas: 'M4 6h16M4 12h16M4 18h16M8 4v4M15 10v4M11 16v4',
  voz: 'M12 3.5a3 3 0 0 1 3 3V11a3 3 0 0 1-6 0V6.500a3 3 0 0 1 3-3zM5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21M8.500 21h7',
  guitarra: 'M20.500 3.500l-7.300 7.300M19 2.500l2.500 2.500M13.200 10.800c-1.600-1.600-3.300-.9-4 .4-.6 1.100-1.300 1.100-2.600 1.300-2.700.5-4.100 3.200-2 6s5.500 1.700 6-1c.2-1.300.2-2 1.300-2.600 1.300-.7 2-2.500 1.300-4.100zM7.200 16.800l2-2',
  violao: 'M20.500 3.500l-7 7M19 2.500l2.500 2.500M13.500 10.500c-1.500-1.500-3.800-1.300-4.700.3-.5 1-1 1.400-2.200 1.800-2.900 1-3.800 4-1.900 6.300s5.300 1.600 6.300-1.300c.4-1.200.8-1.700 1.800-2.300 1.600-.9 2.200-3.300.7-4.800zM8.800 13.700a1.500 1.500 0 1 0 1.500 1.500',
  baixo: 'M21 3l-8 8M19 2.500l1 2M17.300 4.300l1 2M15.600 6l1 2M13 11c-1-1.800-3.300-1.700-4.200-.2-.6 1-.5 2-2 2.300-3 .6-4 3.400-2.200 5.800s5.500 1.500 6.100-1.200c.3-1.400 1-1.300 2-1.900 1.500-.9 1.900-3.200.3-4.800z',
  bateria: 'M4 11c0-1.700 3.600-3 8-3s8 1.300 8 3-3.600 3-8 3-8-1.300-8-3zM4 11v6c0 1.700 3.600 3 8 3s8-1.300 8-3v-6M9 9L4.500 3.500M15 9l4.500-5.500', teclado: 'M3 6h18v12H3zM9 6v7M15 6v7M9 13v5M15 13v5',
  sopro: 'M3 10h11c3 0 4.500-2 7-4v12c-2.500-2-4-4-7-4H3zM7 10V7M10 10V7M13 10V7', outro: 'M9 18V6l10-2v12M9 18a2.700 2.400 0 1 1-5.400 0 2.700 2.400 0 0 1 5.400 0zM19 16a2.700 2.400 0 1 1-5.400 0 2.700 2.400 0 0 1 5.400 0z',
};
D.percussao = D.bateria;
/** "!" no começo do desenho: cheio em vez de traço. */
export function icone(nome) {
  const d = D[nome] || D.outro, cheio = d[0] === '!', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 22, height: 22, 'aria-hidden': 'true', fill: cheio ? 'currentColor' : 'none', stroke: cheio ? 'none' : 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) s.setAttribute(k, v);
  p.setAttribute('d', cheio ? d.slice(1) : d);
  s.append(p);
  return s;
}
