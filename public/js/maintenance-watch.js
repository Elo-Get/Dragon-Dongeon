// Bascule sur la page de maintenance dès qu'une mise à jour du serveur commence
// (fichier d'état écrit par deploy/vm/*.sh et servi par nginx). Sans nginx (npm run dev),
// la route n'existe pas : la surveillance s'arrête d'elle-même.
(() => {
  let misses = 0;
  const check = async () => {
    try {
      const r = await fetch('/__maintenance/status.json', { cache: 'no-store' });
      if (r.status === 404) { if (++misses >= 3) clearInterval(timer); return; }
      const s = await r.json();
      if (s.active) location.reload();
    } catch { /* réseau coupé : le prochain essai dira si c'est une maintenance */ }
  };
  const timer = setInterval(check, 10000);
})();
