// Allowed transitions for a fighter. Anything not listed is refused, which keeps
// (for example) a knocked-down fighter from starting a punch.
const UP = ['Idle', 'Ready', 'Guarding', 'Moving', 'Punching', 'Blocking', 'Exhausted'];
const HURT = ['Staggering', 'LosingBalance', 'Falling', 'Defeated'];
export const TRANSITIONS = {
  Idle: [...UP, ...HURT], Ready: [...UP, ...HURT], Guarding: [...UP, ...HURT], Moving: [...UP, ...HURT],
  Punching: [...UP, ...HURT], Blocking: [...UP, ...HURT], Exhausted: [...UP, ...HURT],
  Staggering: ['Ready', 'Guarding', 'Exhausted', 'Staggering', 'LosingBalance', 'Falling', 'Defeated'],
  LosingBalance: ['Staggering', 'Falling', 'Defeated'],
  Falling: ['KnockedDown', 'Defeated'],
  KnockedDown: ['Recovering', 'Defeated'],
  Recovering: ['GettingUp', 'Defeated'],
  GettingUp: ['Ready', 'Defeated'],
  Defeated: [],
};
export class StateMachine {
  constructor(initial = 'Ready') { this.initial = initial; this.reset(); }
  reset() { this.state = this.initial; this.time = 0; }
  can(next) { return next === this.state || TRANSITIONS[this.state].includes(next); }
  to(next) {
    if (next === this.state) return true;
    if (!this.can(next)) return false;
    this.state = next; this.time = 0; return true;
  }
  update(dt) { this.time += dt; }
  is(...s) { return s.includes(this.state); }
  get upright() { return !this.is('Falling', 'KnockedDown', 'Recovering', 'GettingUp', 'Defeated'); }
}
