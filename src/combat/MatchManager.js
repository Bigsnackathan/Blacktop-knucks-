// Match lifecycle: intro → fight ⇄ count → rest → … → over. No rendering; emits events.
export class MatchManager {
  constructor(config, emit = () => {}) {
    this.config = { rounds: 3, roundSeconds: 120, restSeconds: 20, threeKnockdownRule: true, ...config };
    this.emit = emit;
    this.phase = 'intro'; this.round = 1; this.time = 3; this.elapsed = 0;
    this.stats = ['player', 'opponent'].reduce((o, k) => (o[k] = {
      thrown: 0, landed: 0, blocks: 0, dodges: 0, knockdowns: 0, damage: 0, roundDamage: 0, roundKnockdowns: 0, points: 0,
    }, o), {});
    this.result = null; this.down = null; this.count = 0;
  }
  get fighting() { return this.phase === 'fight'; }
  recordHit(attacker, impact) {
    const s = this.stats[attacker];
    s.landed++; s.damage += impact; s.roundDamage += impact;
  }
  knockdown(who) {
    if (this.phase !== 'fight') return;
    const other = who === 'player' ? 'opponent' : 'player';
    this.stats[other].knockdowns++; this.stats[other].roundKnockdowns++;
    this.down = who; this.count = 0; this.countClock = 0; this.phase = 'count';
    this.emit('knockdown', who);
    if (this.config.threeKnockdownRule && this.stats[other].roundKnockdowns >= 3) this.finish(other, 'TKO');
  }
  // Called when the fallen fighter is back up.
  recovered() {
    if (this.phase !== 'count') return;
    this.down = null; this.phase = 'fight'; this.emit('resume');
  }
  finish(winner, method) {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.result = { winner, method, round: this.round, duration: this.elapsed };
    this.emit('over', this.result);
  }
  scoreRound() {
    const p = this.stats.player, o = this.stats.opponent;
    let ps = 10, os = 10;
    const margin = (p.roundDamage + p.roundKnockdowns) - (o.roundDamage + o.roundKnockdowns);
    if (margin > 0.15) os -= 1 + p.roundKnockdowns; else if (margin < -0.15) ps -= 1 + o.roundKnockdowns;
    p.points += ps; o.points += os;
    p.roundDamage = o.roundDamage = p.roundKnockdowns = o.roundKnockdowns = 0;
  }
  update(dt) {
    if (this.phase === 'over') return;
    if (this.phase === 'intro') {
      this.time -= dt;
      if (this.time <= 0) { this.phase = 'fight'; this.time = this.config.roundSeconds; this.emit('bell', 'start'); }
    } else if (this.phase === 'fight') {
      this.time -= dt; this.elapsed += dt;
      if (this.time <= 0) {
        this.emit('bell', 'end'); this.scoreRound();
        if (this.round >= this.config.rounds) {
          const d = this.stats.player.points - this.stats.opponent.points;
          this.finish(d > 0 ? 'player' : d < 0 ? 'opponent' : 'draw', 'Decision');
        } else { this.phase = 'rest'; this.time = this.config.restSeconds; this.emit('rest'); }
      }
    } else if (this.phase === 'rest') {
      this.time -= dt;
      if (this.time <= 0) { this.round++; this.phase = 'intro'; this.time = 3; this.emit('round', this.round); }
    } else if (this.phase === 'count') {
      this.countClock += dt; this.elapsed += dt;
      if (this.countClock >= 1) {
        this.countClock -= 1; this.count++; this.emit('count', this.count);
        if (this.count >= 10) this.finish(this.down === 'player' ? 'opponent' : 'player', 'Knockout');
      }
    }
  }
  accuracy(who) { const s = this.stats[who]; return s.thrown ? Math.min(1, s.landed / s.thrown) : 0; }
}
