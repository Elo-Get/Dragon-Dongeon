// Clés Redis et durées de vie (feuille « Paramètres (clés techniques) » du cahier des exigences).
export const K = {
  session: (sid) => `session:${sid}`,                    // 24 h — session révocable
  playerSessions: (pid) => `player:${pid}:sessions`,     // ensemble des sessions d'un joueur
  presence: (pid) => `presence:${pid}`,                  // 30 s renouvelé — présence, refus double connexion
  online: () => 'online',                                // ZSET joueurs en ligne (score = expiration)
  party: (code) => `party:${code}`,                      // 10 min — groupe et code d'invitation
  partyMembers: (code) => `party:${code}:members`,       // 10 min — membres du groupe
  partyTrade: (code) => `party:${code}:trade`,           // 10 min — échange d'objets en cours dans le salon
  playerParty: (pid) => `player:${pid}:party`,           // 10 min — groupe courant du joueur
  playerGame: (pid) => `player:${pid}:game`,             // partie en cours du joueur
  reconnect: (pid) => `reconnect:${pid}`,                // 60 s — fenêtre de reconnexion
  game: (gid) => `game:${gid}`,                          // instance hôte d'une partie
  rlChat: (pid) => `rl:chat:${pid}`,                     // 10 s — 5 messages
  rlInput: (pid, sec) => `rl:input:${pid}:${sec}`,       // 1 s — 30 entrées
  lbGlobal: () => 'lb:global',                           // aucun TTL — reconstructible depuis MongoDB
  lbWeekly: (week) => `lb:weekly:${week}`,               // 12 semaines
  lbNames: () => 'lb:names',                             // pseudo des joueurs classés
  pendingSaves: () => 'pending:saves',                   // sauvegardes à rejouer après panne MongoDB
  instanceChannel: (id) => `instance:${id}`,             // canal pub/sub d'une instance
  balanceChannel: () => 'balance:updated',
};
