import Phaser from 'phaser';
import { Art } from '../assets/Art';
import { ensureAtlas } from '../assets/lazy';
import { applyEraArt } from '../assets/eraSkins';
import { applyMood } from '../assets/moodArt';
import { setPlaceholderLabels } from '../assets/placeholders';
import { BALANCE } from '../config/balance';
import { DEPTH, DESIGN_H, DESIGN_W } from '../config/display';
import { FEEL } from '../config/feel';
import { ARENA } from '../data/arena';
import { HERO, PILLAR } from '../data/entities';
import { SAMANID_DECOR } from '../data/lamps';
import { BLESSINGS, SYNERGIES, pickBlessings, quiverGain, synergiesFor, WASTE_SCORE, type BlessingKind, type SynergyId } from '../data/blessings';
import { FINISHERS } from '../data/finishers';
import { Moments } from '../data/moments';
import { ERAS, combineMods, type EraDef } from '../data/eras';
import { OMENS, pickOmen, applyOmenToWave, type OmenDef, type OmenMods } from '../data/omens';
import { DebugOverlay } from '../debug/DebugOverlay';
import { Boss } from '../entities/Boss';
import { Decor } from '../entities/Decor';
import { IcePillar } from '../entities/IcePillar';
import type { Enemy, EnemyHooks, EnemyWorld } from '../entities/Enemy';
import { Caravan } from '../entities/Caravan';
import { Hero } from '../entities/Hero';
import { Pot, type PotLoot } from '../entities/Pot';
import { Atmosphere } from '../render/Atmosphere';
import { SandFx } from '../render/SandFx';
import { services } from '../services';
import { AimSystem } from '../systems/AimSystem';
import { BookWard } from '../systems/BookWard';
import type { ElephantPhase } from '../systems/elephantRules';
import { LibraryLamps } from '../systems/LibraryLamps';
import { AimView } from '../systems/AimView';
import { ArenaCollider } from '../systems/ArenaCollider';
import { shotFor } from '../systems/charge';
import { FX } from '../systems/FX';
import { Hazards } from '../systems/Hazards';
import { Pickups } from '../systems/Pickups';
import { ProjectileSystem, type ArrowEndEvent, type HitEvent, type Point, type Target } from '../systems/ProjectileSystem';
import { setFireMul } from '../entities/Enemy';
import type { SfxName } from '../systems/Audio';
import { Simorgh } from '../systems/Simorgh';
import { TeamFinisher } from '../systems/TeamFinisher';
import { TimeCtl } from '../systems/TimeCtl';
import { Volley } from '../systems/Volley';
import { Powers } from '../systems/Powers';
import { PowerMeter } from '../systems/powerMeter';
import { SAND, SandCycle, type SandPhase } from '../systems/sandRules';
import { Surprises } from '../systems/Surprises';
import { Happenings } from '../systems/Happenings';
import { pickGait } from '../systems/gaits';
import type { MoodDef } from '../data/moods';
import { completeEra, currentEra, isDirectEntry, isEraTestMode, unlockedIndex } from '../systems/eraProgress';
import { readStartParam } from '../services/links';
import { WaveSystem, type WaveInfo } from '../systems/WaveSystem';
import { DamageNumbers } from '../ui/DamageNumbers';
import { BossGuide } from '../systems/bossGuide';
import { Tutorial } from '../systems/Tutorial';
import { finalize, epicLineFor, type RunStats } from '../systems/score';
import { avatarColor, avatarTex } from '../ui/avatar';
import { vGradientTex } from '../ui/kit';
import { easeInCubic, easeInOutSine } from '../utils/ease';
import { faDigits } from '../utils/fa';
import type { TeamGate } from '../ui/TeamToasts';
import type { HudScene } from './HudScene';
import type { ResultData } from './ResultScene';

/** The raised top line during the boss fight: arrows fly past the wall to him (and fade in the sky). */
const FIGHT_TOP = 40;

/** The little fanfare each blessing plays as it lands. */
const BLESSING_SFX: Record<BlessingKind, SfxName> = {
  heart: 'heartFill',
  quiver: 'triple',
  power: 'golden',
  flame: 'fireHit',
  fortune: 'pip',
  feather: 'featherChime',
  heavy: 'slam',
  pierce: 'intercept',
  bounce: 'bounce',
  ward: 'barrierUp',
  steady: 'ui',
  eagleEye: 'golden',
  reroll: 'whoosh',
};

interface Flight {
  t: number;
  ms: number;
  full: boolean;
  x0: number;
  y0: number;
  arrow: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  beam: Phaser.GameObjects.Image;
  carry: number;
  lastX: number;
  lastY: number;
}

/**
 * Three waves, then the White Div rises and fights (barrier, stun, summons), ending with the team
 * finisher, the Arrow of Arash. The group fights along: every hit feeds the group Div (HUD), a
 * teammate revives the hero once (rescue), and the teammates' volley answers a crowded arena.
 * Systems are independent; this scene builds them, wires their signals into sound, effects, camera
 * and HUD, and implements the enemies' hooks.
 */
export class GameScene extends Phaser.Scene implements EnemyHooks {
  private timeCtl!: TimeCtl;
  private fx!: FX;
  private atmosphere!: Atmosphere;
  private decor!: Decor;
  private boss!: Boss;
  private simorgh!: Simorgh;
  private aim!: AimSystem;
  private aimView!: AimView;
  private hero!: Hero;
  private waves!: WaveSystem;
  private collider!: ArenaCollider;
  private projectiles!: ProjectileSystem;
  private numbers!: DamageNumbers;
  private debug!: DebugOverlay;
  private hud!: HudScene;
  private tutorial: Tutorial | null = null;
  /** 'title': held at dusk behind the title screen; 'flying': the camera dives in; 'play'. */
  private mode: 'title' | 'flying' | 'play' = 'play';
  private dusk: Phaser.GameObjects.Image | null = null;
  private embers: Phaser.GameObjects.Particles.ParticleEmitter[] = [];
  /** The Div's eyes, glowing through the title's dusk. */
  private titleEyes: Phaser.GameObjects.Image[] = [];
  private titleT = 0;
  private readonly camK = { k: 0 };
  // Run stats for the Result screen.
  private shots = 0;
  private goldenShots = 0;
  private damageDealt = 0;
  private heartsLost = 0;
  private reachedBoss = false;
  private ended = false;
  // Powers & surprises (M5.5)
  private powers!: Powers;
  private surprises!: Surprises;
  private readonly meter = new PowerMeter();
  private powersUsed = 0;
  private goldenStreak = 0;
  private goldenImpDone = false;
  private homaAt = -1;
  private homaBlessed = false;
  /** startRun waits for the HUD (it is relaunched a frame after this scene starts). */
  private pendingStart = false;
  private finisher: TeamFinisher | null = null;
  private flight: Flight | null = null;
  private volley!: Volley;
  private volleyCount = 0;
  private volleyCooldown = 0;
  private runMs = 0;
  private rescueUsed = false;
  private rescuing = false;
  private readonly targets: Target[] = [];
  private readonly world: EnemyWorld = { heroX: 0, heroY: 0, aiming: false, aimX: 0, aimY: 0, aimDX: 0, aimDY: -1 };
  private readonly tmp: Point = { x: 0, y: 0 };
  private hearts = 0;
  private combo = 0;
  private bestCombo = 0;
  private kills = 0;
  private bossDamage = 0;
  private defeated = false;
  private won = false;
  private simorghDone = false;
  private lastShot = '-';
  private wasGolden = false;
  // M6: omens, hazards, pots, pickups, triple, moments
  private hazards!: Hazards;
  private pickups!: Pickups;
  private pots: Pot[] = [];
  private readonly fireZones: { x: number; y: number; r: number }[] = [];
  private omen: OmenDef | null = null;
  /** The era being fought in (art skin, waves, rule, boss name). */
  private era!: EraDef;
  private testRun = false;
  private armorTipShown = false;
  /** The elephant's one-time hint, fired with its first wind-up. */
  private elephantHintShown = false;
  /** First-run hints for the ward bosses (the White Div and kin), once per run. */
  private readonly bossGuide = new BossGuide();
  /** The tutorial just ended (not skipped): the next toast introduces the power orb. */
  private powerIntroPending = false;
  /** The Seljuk caravan wind: waves use this clock, the Desert Giant carries its own. */
  private sand: SandCycle | null = null;
  private caravan: Caravan | null = null;
  private sandFx: SandFx | null = null;
  private sandHintShown = false;
  private bossSandHintShown = false;
  /** The Library of Bukhara (Samanid era): its lamps and the Div's cold breath. */
  private library: LibraryLamps | null = null;
  private ward: BookWard | null = null;
  /** The Gate of Gurganj (Khwarazmian era): the frozen pillar that bends the ricochet. */
  private ice: IcePillar | null = null;
  private iceTeachShown = false;
  private iceThawTipShown = false;
  private iceBankTipShown = false;
  private iceBankHits = 0;
  /** The era's rule combined with the day's omen. */
  private rules: OmenMods = {};
  /** The run's time of day / season (data/moods.ts). */
  private mood!: MoodDef;
  /** Weather, historical events and the sky (systems/Happenings.ts). */
  private happenings!: Happenings;
  private moodPainted = false;
  private readonly moments = new Moments();
  private tripleShots = 0;
  private staggerLeft = 0;
  private speedLines!: Phaser.GameObjects.Image;
  private powerGainMul = 1;
  private flameBowStreak: number = BALANCE.surprises.flameBow.goldenStreak;
  private bonusScore = 0;
  /** Blessings chosen between waves this run (a blessing is never offered twice). */
  private readonly blessingsTaken: BlessingKind[] = [];
  /** Run-wide boons the blessings grant (stacked for the rest of the run, not per shot). */
  private arrowDamageMul = 1;
  private extraPierce = 0;
  private steady = false;
  private blessingPowerMul = 1;
  private blessingRerolls = 1;
  /** Blessing offers still to come after the current one (a reroll card is dead on the last). */
  private blessingOffersLeft = 0;
  /** Named synergies woken this run (both halves of their pair are held). */
  private readonly synergies: SynergyId[] = [];

  constructor() {
    super('Game');
  }

  create(data?: { title?: boolean; eras?: boolean }): void {
    const { audio, haptics } = services;
    this.mode = data?.title ? 'title' : 'play';
    this.tutorial = null;
    this.dusk = null;
    this.embers = [];
    this.titleEyes = [];
    this.titleT = 0;
    this.shots = this.goldenShots = this.damageDealt = this.heartsLost = 0;
    this.reachedBoss = this.ended = false;
    this.meter.value = 0;
    this.powersUsed = this.goldenStreak = 0;
    this.goldenImpDone = this.homaBlessed = this.pendingStart = false;
    this.homaAt = -1;
    this.hearts = services.settings.difficulty.hearts;
    this.combo = this.bestCombo = this.kills = this.bossDamage = 0;
    this.defeated = this.won = this.simorghDone = false;
    this.finisher = null;
    this.flight = null;
    this.volleyCount = this.volleyCooldown = this.runMs = 0;
    this.rescueUsed = this.rescuing = false;
    this.tripleShots = 0;
    this.staggerLeft = 0;
    this.powerGainMul = 1;
    this.flameBowStreak = BALANCE.surprises.flameBow.goldenStreak;
    this.bonusScore = 0;
    this.blessingsTaken.length = 0;
    this.arrowDamageMul = 1;
    this.extraPierce = 0;
    this.steady = false;
    this.blessingPowerMul = 1;
    this.blessingRerolls = 1;
    this.blessingOffersLeft = 0;
    this.synergies.length = 0;
    // Phaser reuses this scene object on restart: per-run caches must start empty, or arrows
    // would test against the previous run's (destroyed) enemies and pots.
    this.targets.length = 0;
    this.fireZones.length = 0;
    this.world.timeMul = 1;
    setFireMul(1);
    // The omen of the day (same for the whole group; ?omen=<id> overrides, ?omen= turns it off).
    this.omen = pickOmen(new Date(), new URLSearchParams(window.location.search).get('omen'));
    this.era = currentEra();
    this.testRun = isEraTestMode();
    this.armorTipShown = false;
    this.elephantHintShown = false;
    this.bossGuide.reset();
    this.powerIntroPending = false;
    this.sand = null;
    this.caravan = null;
    this.sandFx = null;
    this.sandHintShown = false;
    this.bossSandHintShown = false;
    this.ice = null;
    this.iceTeachShown = false;
    this.iceThawTipShown = false;
    this.iceBankTipShown = false;
    this.iceBankHits = 0;
    const diff = services.settings.difficulty;
    this.rules = combineMods(combineMods(this.era.mods, this.omen?.mods), { enemySpeedMul: diff.enemySpeedMul, scoreMul: diff.scoreMul });
    applyEraArt(this, this.era);
    const moodPick = applyMood(this, this.era);
    this.mood = moodPick.mood;
    this.rules = combineMods(this.rules, this.mood.mods);

    this.timeCtl = new TimeCtl(this);
    // Camera moves (intro push-in, the finisher's flight) never show past the arena's edges.
    this.cameras.main.setBounds(0, 0, DESIGN_W, DESIGN_H);
    const fx = (this.fx = new FX(this, this.timeCtl));
    this.atmosphere = new Atmosphere(this, this.timeCtl, this.era.skin === null);
    this.boss = new Boss(this, this.timeCtl);
    this.decor = new Decor(this, this.timeCtl, this.era.id === 'samanid' ? SAMANID_DECOR : ARENA.decor, ARENA.pillars);
    if (this.era.id === 'seljuk') {
      this.caravan = new Caravan(this);
      this.sandFx = new SandFx(this);
    }
    this.collider = new ArenaCollider(ARENA.walls, ARENA.pillars.map((p) => ({
      x: p.x + PILLAR.collision.x, y: p.y + PILLAR.collision.y, w: PILLAR.collision.w, h: PILLAR.collision.h,
    })));
    // The frozen pillar joins the collider itself, so the dotted preview and the real arrow bounce
    // off exactly the same rect at exactly the same place.
    if (this.era.id === 'khwarazmian') this.ice = new IcePillar(this, this.collider);

    this.hero = new Hero(this, ARENA.hero.x, ARENA.hero.y, fx);
    const launch = { x: this.hero.bowX, y: this.hero.bowY };
    this.world.heroX = this.hero.x + HERO.hitbox.x;
    this.world.heroY = this.hero.y + HERO.hitbox.y;
    this.world.aimX = launch.x;
    this.world.aimY = launch.y;

    this.waves = new WaveSystem(this, this, this.era.waves, this.era.hpScale * services.settings.difficulty.enemyHpMul);
    this.numbers = new DamageNumbers(this);
    this.projectiles = new ProjectileSystem(this, this.collider, () => this.allTargets(), fx);
    this.volley = new Volley(this, {
      enemies: () => this.waves.enemies,
      onHit: (e, archer, damage, outcome, x, y) => {
        fx.hitSparks(x, y, false, archer.color);
        fx.shake('hit');
        services.audio.play('hit');
        if (outcome === 'blocked') return;
        this.hud.allyDamage(archer.member, damage);
        if (outcome === 'kill') {
          fx.swirl(e.bodyX, e.bodyY, FEEL.particles.deathSmoke, 30);
          fx.sparkles(e.bodyX, e.bodyY);
          services.audio.play('kill');
        }
      },
      onMiss: (x, y) => fx.absorb(x, y),
    });
    this.surprises = new Surprises(this, {
      fx, hero: this.hero, timeCtl: this.timeCtl,
      onHomaBlessing: () => this.homaBlessing(),
    });

    this.scene.launch('Hud', { hidden: this.mode === 'title' });
    const hud = (this.hud = this.scene.get('Hud') as HudScene);
    // The mood drains colour (snow, grey skies, night) unless it has its own painted arena.
    this.moodPainted = moodPick.painted;
    if (this.restDesat() > 0) this.atmosphere.desaturate(this.restDesat(), 0);
    this.happenings = new Happenings(this, this.era, this.mood, this.decor.flames(), moodPick.painted, {
      enemies: () => this.waves.enemies,
      hero: () => ({ x: this.hero.bowX, y: this.hero.bowY }),
      canSurprise: () => this.mode === 'play' && !this.tutorial && !this.reachedBoss && !this.ended && !this.defeated && !this.finisher && !this.rescuing,
      headline: (k, t, l, c) => this.hud.showHeadline(k, t, l, c),
      baseDrift: () => this.rules.arrowDriftDegPerSec ?? 0,
      baseFire: () => this.rules.fireMul ?? 1,
      setDrift: (d) => { this.projectiles.driftDegPerSec = d; },
      setFire: (m) => {
        setFireMul(m);
        this.decor.fireMul = m;
      },
      setEnemyTime: (m) => { this.world.timeMul = m; },
      decree: () => {
        this.waves.clearAll(this.hero.bowX, this.hero.bowY, 1.4);
        this.fx.flashTo(0.35, 260);
        services.audio.play('shockwave');
        services.haptics.play('heavy');
      },
      treasury: () => {
        this.bonusScore += 400;
        this.meter.addRaw(0.3);
        this.fx.coinBurst(DESIGN_W / 2, 900, 16);
        services.audio.play('pip');
      },
      blessing: () => {
        if (this.hearts < services.settings.difficulty.hearts) {
          this.hearts++;
          this.hud.setHearts(this.hearts);
          services.audio.play('heartFill');
        } else {
          this.bonusScore += 250;
        }
      },
      reinforcements: () => {
        this.tripleShots = Math.min(BALANCE.triple.max, this.tripleShots + BALANCE.triple.charges);
        this.hud.setTriple(this.tripleShots);
        services.audio.play('triple');
      },
      uprising: () => {
        const n = 4 + Math.floor(Math.random() * 2);
        for (let i = 0; i < n; i++) {
          const x = ARENA.walls.left + 120 + Math.random() * (ARENA.walls.right - ARENA.walls.left - 240);
          this.time.delayedCall(i * 260, () => {
            // The band stops arriving if the boss rose, the run ended or a cutscene began meanwhile.
            if (this.reachedBoss || this.ended || this.finisher || this.rescuing) return;
            this.waves.spawnOne('imp', x, undefined, { gait: pickGait('imp', 1), speedMul: this.rules.enemySpeedMul });
          });
        }
        this.bonusScore += 200;
        services.audio.play('horn');
      },
      struck: (e, damage, killed) => this.powerHitEnemy(e, damage, killed ? 'kill' : 'hit'),
    });
    this.powers = new Powers(this, {
      fx, timeCtl: this.timeCtl, atmosphere: this.atmosphere, hero: this.hero, boss: this.boss, decor: this.decor,
      projectiles: this.projectiles,
      enemies: () => this.waves.enemies,
      setAim: (on) => {
        if (!on) this.aim.cancel();
        this.aim.enabled = on && this.canAim();
      },
      onEnemyHit: (e, damage, outcome) => this.powerHitEnemy(e, damage, outcome),
      onBossHit: (damage, x, y) => {
        this.bossDamage += damage;
        this.damageDealt += damage;
        this.hud.setBossHp(this.boss.brain.hpPct);
        this.numbers.spawn(x, y - 40, damage, true);
        this.feedGroup(x, y, damage, true, false);
      },
      heal: (n) => {
        const before = this.hearts;
        this.hearts = Math.min(services.settings.difficulty.hearts, this.hearts + n);
        if (this.hearts !== before) this.hud.setHearts(this.hearts);
      },
      raiseChain: () => this.hud.group?.raiseChain(),
    });
    this.aim = new AimSystem(this, launch, (p) => hud.isPointerOverUi(p));
    this.aimView = new AimView(this, this.aim, this.collider, launch, () => this.allTargets(), () => this.ice?.rect ?? null);

    // Pots on the floor: each hides something, rolled once per run.
    const loot = BALANCE.pots.loot;
    const lootRoll = (): PotLoot => {
      const r = Math.random();
      return r < loot.coins ? 'coins' : r < loot.coins + loot.triple ? 'triple' : 'heart';
    };
    // The ice pillar stands where the middle pot used to: the gate's floor is the mechanic's.
    this.pots = ARENA.pots.filter((d) => this.era.id !== 'khwarazmian' || d.x !== ARENA.hero.x).map((d) => {
      const pot = new Pot(this, d, (p, x, y) => this.potBreak(p, x, y));
      pot.loot = lootRoll();
      return pot;
    });

    // Hazards (slinger stones, the Div's boulders) and pot pickups.
    this.hazards = new Hazards(this, fx, {
      onRockLand: (_x, _y, nearHero) => {
        if (nearHero) this.staggerBow(900);
      },
      onBoulderLand: (x, y, nearHero) => this.boulderLands(x, y, nearHero),
      onIntercept: (kind, x, y) => this.hazardIntercepted(kind, x, y),
    }, () => ({ x: this.hero.bowX, y: this.hero.bowY }));
    this.pickups = new Pickups(this, fx, () => ({ x: this.hero.bowX, y: this.hero.bowY }), {
      onCoins: (x, y) => {
        this.bonusScore += BALANCE.pots.coinsScore;
        if (this.meter.addRaw(BALANCE.pots.coinsPower) > 0) {
          const p = this.toScreen(x, y);
          this.hud.powerSpark(p.x, p.y);
        }
        this.fx.coinBurst(x, y, 4);
        services.audio.play('pip');
      },
      onHeart: (x, y) => {
        if (this.hearts < services.settings.difficulty.hearts) {
          this.hearts++;
          this.hud.setHearts(this.hearts);
          services.audio.play('heartFill');
        } else {
          this.bonusScore += 150;
          this.fx.coinBurst(x, y, 6);
        }
        void y;
      },
      onTriple: () => {
        this.tripleShots = Math.min(BALANCE.triple.max, this.tripleShots + BALANCE.triple.charges);
        this.hud.setTriple(this.tripleShots);
        this.surprises.call('سه‌تیر!', DESIGN_W / 2, this.hero.bowY - 260, ['#fff4c0', '#ffd24a', '#c98a24'], 56);
        services.audio.play('triple');
        services.haptics.play('medium');
      },
    });

    // An arrow through a flame catches fire: the braziers, and the era's lamps.
    this.rebuildFireZones();
    this.projectiles.fireZones = () => this.fireZones;
    this.projectiles.onIgnite.add(({ x, y }) => {
      this.fx.flameLick(x, y);
      this.fx.sparkleAt(x, y, 26);
      services.audio.play('fireHit');
      services.haptics.play('tick');
    });

    // The Library of Bukhara: three lamps the Div can snuff, and the fire arrow that opens him.
    if (this.era.id === 'samanid') {
      this.library = new LibraryLamps(this.decor.lamps(), fx);
      this.ward = new BookWard({
        lamps: this.library,
        boss: this.boss,
        fx,
        hud: this.hud,
        onZonesChanged: () => this.rebuildFireZones(),
      });
      this.rebuildFireZones();
      this.projectiles.onLampTouch.add(({ lamp }) => this.ward?.touchLamp(lamp));
      this.exposeWardForTests();
    }

    // Speed lines while the bow is fully drawn.
    this.speedLines = this.add.image(DESIGN_W / 2, DESIGN_H / 2, 'fx_speedlines')
      .setScrollFactor(0).setDepth(DEPTH.flash - 1).setBlendMode(Phaser.BlendModes.ADD)
      .setDisplaySize(DESIGN_W + 80, DESIGN_H + 80).setAlpha(0);

    // The era's colour grade (or else the omen's) over the whole run and the title behind it.
    const grade = this.runGrade();
    if (grade) this.atmosphere.applyOmen(vGradientTex(this, 'ui_grad_omen', grade.top, grade.mid, grade.bottom), grade.alpha, 900);

    this.simorgh = new Simorgh(this, this.timeCtl, {
      bow: () => launch,
      onGust: (ms) => {
        this.decor.gust(this, ms);
        this.atmosphere.gust(ms);
      },
      onFeatherLanded: (x, y) => {
        this.hero.setFeather(true);
        this.aimView.guided = true;
        fx.goldenBurst(x, y);
        haptics.play('medium');
      },
    });

    // Audio must be unlocked from a gesture.
    this.input.on(Phaser.Input.Events.POINTER_DOWN, () => audio.unlock());
    this.input.on(Phaser.Input.Events.POINTER_UP, () => audio.unlock());

    // ---- aim & arrows ----
    this.aim.onStart.add(() => audio.startDraw());
    this.aim.onCancel.add(() => {
      audio.stopDraw();
      audio.stopHum();
    });
    this.aim.onGoldenOpen.add(() => {
      audio.play('golden');
      audio.startHum(BALANCE.bow.goldenMs);
      if (FEEL.goldenHaptic) haptics.play('tick');
      fx.goldenBurst(launch.x, launch.y);
    });
    this.aim.onFire.add((e) => {
      audio.stopDraw();
      audio.stopHum();
      audio.play('release', e.charge);
      haptics.play('light');
      this.shots++;
      if (e.shot.crit || this.hero.feathered) this.goldenShots++;
      this.trackGoldenStreak(e.shot.crit);
      // The run's blessings bend every arrow: heavier heads, one more body pierced.
      if (this.arrowDamageMul !== 1) e.shot.damage = Math.max(1, Math.round(e.shot.damage * this.arrowDamageMul));
      if (this.extraPierce) e.shot.pierce += this.extraPierce;
      if (this.hero.feathered) {
        // The Simorgh's feather: a guided golden arrow, straight for the gem.
        const shot = shotFor({ charge: 1, phase: 'golden' });
        if (this.arrowDamageMul !== 1) shot.damage = Math.max(1, Math.round(shot.damage * this.arrowDamageMul));
        if (this.extraPierce) shot.pierce += this.extraPierce;
        this.hero.release(true);
        this.aimView.guided = false;
        this.projectiles.fire(launch.x, launch.y, e.dirX, e.dirY, shot, {
          feather: true,
          fire: this.hero.flaming || this.hasSynergy('arash'),
          homing: () => (this.boss.brain.fighting ? this.boss.gemPoint(this.tmp) : null),
        });
        audio.play('featherChime');
      } else {
        this.hero.release(e.shot.crit);
        const burning = this.hero.flaming;
        if (this.tripleShots > 0) {
          // سه‌تیر: a fan of three — the centre arrow keeps its charge, the sides are supporting fire.
          // «تیرِ اژدها» (quiver + flame) makes the whole fan burn, not just the centre arrow.
          this.tripleShots--;
          this.hud.setTriple(this.tripleShots);
          const fanFire = burning || this.hasSynergy('dragon');
          const a0 = Math.atan2(e.dirY, e.dirX);
          const spread = Phaser.Math.DegToRad(BALANCE.triple.spreadDeg);
          for (const sign of [-1, 1] as const) {
            const a = a0 + sign * spread;
            this.projectiles.fire(launch.x, launch.y, Math.cos(a), Math.sin(a), {
              damage: Math.max(1, Math.round(e.shot.damage * BALANCE.triple.sideDamageMul)),
              crit: false, speed: e.shot.speed, pierce: 0,
            }, { flame: fanFire, fire: fanFire });
          }
          this.projectiles.fire(launch.x, launch.y, e.dirX, e.dirY, e.shot, { flame: fanFire, fire: fanFire });
          audio.play('triple', 0.7);
        } else {
          this.projectiles.fire(launch.x, launch.y, e.dirX, e.dirY, e.shot, { flame: burning, fire: burning });
        }
      }
      this.lastShot = `${e.shot.damage}${e.shot.crit ? ' CRIT' : ''} @${Math.round(e.charge * 100)}%`;
    });
    this.projectiles.onHit.add((e) => this.onArrowHit(e));
    this.projectiles.onBounce.add((e) => {
      fx.bounce(e.x, e.y);
      audio.play('bounce');
    });
    this.projectiles.onEnd.add((e) => this.onArrowEnd(e));

    // ---- waves & boss ----
    this.waves.onWaveStart.add((w) => {
      this.announceWave(w);
      this.happenings.waveStarted(w.index);
      this.maybeGoldenImp();
    });
    this.waves.onWaveCleared.add((w) => this.offerBlessing(w));
    this.waves.onAllCleared.add(() => this.time.delayedCall(1200, () => this.startBossIntro()));
    this.wireBoss();
    this.exposeElephantForTests();
    this.exposeSandForTests();
    this.exposeIceForTests();

    this.events.on(Phaser.Scenes.Events.PAUSE, () => {
      this.aim.cancel();
      audio.stopDraw();
      audio.stopHum();
    });

    this.buildDebug(this.collider.pillars, launch);
    if (this.mode === 'title') this.enterTitle(data?.eras === true);
    else {
      // Restart from the pause menu / Result: the run starts right away.
      services.telegram.closingConfirmation(true);
      this.cameras.main.fadeIn(450, 10, 6, 20);
      this.pendingStart = true;
    }

    // M6: on a weak phone the frame rate decides — light effects by themselves, with a tiny toast.
    services.perf.onAutoReduce.add(() => {
      if (this.mode === 'play' && !this.ended && this.hud?.ready) {
        this.hud.showToast('جلوه‌ها سبک شد', 'برای روان‌ماندن بازی — از «مکث» قابل تغییر است');
      }
    });
  }

  // ---------------------------------------------------------------- title & the flight in

  /** Behind the title screen: dusk, embers, the camera up high, the Div a glowing-eyed silhouette. */
  private enterTitle(eras = false): void {
    const F = FEEL.title;
    const D = F.dusk;
    this.aim.enabled = false;
    this.dusk = this.add.image(-40, -40, vGradientTex(this, 'ui_grad_title_dusk', D.top, D.mid, D.bottom))
      .setOrigin(0).setDisplaySize(DESIGN_W + 80, DESIGN_H + 80).setScrollFactor(0)
      .setDepth(DEPTH.grade + 2.5).setAlpha(D.alpha);
    this.atmosphere.darken(D.darken, 10);
    this.boss.silhouette = 1;
    this.titleEyes = this.boss.eyeGlows.map(() => this.add.image(0, 0, 'fx_glow').setTint(0xff4a1a)
      .setBlendMode(Phaser.BlendModes.ADD).setDepth(DEPTH.grade + 3).setScale(0.9));
    // Two ember layers at different depths (scroll factors), for parallax against the drift.
    const ember = (scale: number, scroll: number, alpha: number, depth: number, rate: number) => {
      const e = this.add.particles(0, 0, 'fx_spark', {
        x: { min: 40, max: DESIGN_W - 40 }, y: { min: DESIGN_H * 0.6, max: DESIGN_H + 40 },
        lifespan: { min: F.embers.lifeMs[0], max: F.embers.lifeMs[1] },
        speedY: { min: -120, max: -50 }, speedX: { min: -25, max: 35 },
        scale: { start: scale, end: 0 }, alpha: { start: alpha, end: 0 },
        tint: [0xff8a2a, 0xffc04a, 0xff5a1a], blendMode: 'ADD',
        frequency: 1000 / services.settings.count(rate), maxParticles: 60,
      }).setScrollFactor(scroll).setDepth(depth);
      e.fastForward(3000);
      this.embers.push(e);
    };
    ember(0.9, 1.25, 1, DEPTH.motes + 1, F.embers.perSec);
    ember(0.5, 0.8, 0.7, DEPTH.grade - 1, F.embers.perSec * 0.7);
    this.placeTitleCamera(0);
    // The boss art is lazy (M6): fetch it in the background while the player reads the title —
    // the silhouette is the placeholder either way, and the real pose swaps in when it arrives.
    void ensureAtlas(this, 'boss');
    this.scene.launch('Title', { eras });
  }

  private placeTitleCamera(drift: number): void {
    const cam = this.cameras.main;
    cam.setZoom(FEEL.title.camZoom);
    cam.centerOn(DESIGN_W / 2 + drift, FEEL.title.focusY);
  }

  /** Title secret: where the Div's glowing eyes are on screen (null once the title is over). */
  titleEyesOnScreen(out: { x: number; y: number }): boolean {
    if (this.mode !== 'title' || !this.titleEyes.length) return false;
    let x = 0;
    let y = 0;
    for (const e of this.titleEyes) {
      x += e.x;
      y += e.y;
    }
    const n = this.titleEyes.length;
    const p = this.toScreen(x / n, y / n);
    out.x = p.x;
    out.y = p.y;
    return true;
  }

  /** Title secret: a tap on the eyes makes them flare; the last one wakes him with a roar. */
  pokeTitleEyes(wake: boolean): void {
    for (const e of this.titleEyes) this.tweens.add({ targets: e, scale: { from: wake ? 2.6 : 1.7, to: 0.9 }, duration: wake ? 900 : 380, ease: 'Cubic.easeOut' });
    if (!wake) {
      services.audio.play('growl');
      return;
    }
    this.boss.poke();
    this.atmosphere.shockwave(0.6, 500);
    this.decor.gust(this, 1200);
    this.atmosphere.gust(1200);
    for (const e of this.embers) e.explode(services.settings.count(20), DESIGN_W / 2, FEEL.title.focusY - 300);
    services.haptics.play('heavy');
  }

  /** «نبرد!»: a short push toward the wall, then the camera sweeps down into the arena. */
  beginPlay(): void {
    if (this.mode !== 'title') return;
    this.mode = 'flying';
    // A stray swipe must not kill a run the player has committed to.
    services.telegram.closingConfirmation(true);
    const F = FEEL.title;
    const cam = this.cameras.main;
    const x0 = cam.midPoint.x;
    const y0 = cam.midPoint.y;
    const z0 = cam.zoom;
    services.audio.play('whoosh');
    this.camK.k = 0;
    this.tweens.add({
      targets: this.camK, k: 1, duration: F.pushMs, ease: 'Sine.easeIn',
      onUpdate: () => {
        const k = this.camK.k;
        cam.setZoom(z0 + (F.pushZoom - z0) * k);
        cam.centerOn(x0 + (DESIGN_W / 2 - x0) * k, y0 - 50 * k);
      },
      onComplete: () => {
        const z1 = cam.zoom;
        const y1 = cam.midPoint.y;
        this.camK.k = 0;
        this.tweens.add({
          targets: this.camK, k: 1, duration: F.flyMs, ease: 'Cubic.easeInOut',
          onUpdate: () => {
            const k = this.camK.k;
            cam.setZoom(z1 + (1 - z1) * k);
            cam.centerOn(DESIGN_W / 2, y1 + (DESIGN_H / 2 - y1) * k);
          },
          onComplete: () => {
            cam.setZoom(1).centerOn(DESIGN_W / 2, DESIGN_H / 2);
            this.mode = 'play';
            this.pendingStart = true;
          },
        });
      },
    });
    // The dusk lifts and the Div steps out of shadow as we arrive; the HUD fades in at the end.
    if (this.dusk) this.tweens.add({ targets: this.dusk, alpha: 0, duration: F.pushMs + F.flyMs, ease: 'Sine.easeInOut' });
    this.atmosphere.darken(0, F.pushMs + F.flyMs);
    this.tweens.add({
      targets: this.boss, silhouette: 0, duration: F.flyMs, delay: F.pushMs,
      onComplete: () => {
        for (const e of this.titleEyes) e.destroy();
        this.titleEyes = [];
      },
    });
    for (const e of this.embers) e.stop();
    // Tween-timed, not clock-timed: on a slow phone the clock runs behind the camera flight,
    // which would start the tutorial while the HUD is still invisible.
    this.hud.reveal(F.flyMs * 0.45, F.pushMs + F.flyMs * 0.55);
  }

  /** The run proper: the tutorial first (first play), then the waves. */
  private startRun(): void {
    this.aim.enabled = true;
    this.applyOmen();
    // Rare: the Homa may glide over this run.
    const homaGuaranteed = this.rules.homaGuaranteed === true;
    if ((homaGuaranteed || (FEEL.surprises.homa.enabled && Math.random() < BALANCE.surprises.homa.chancePerRun))) {
      this.homaAt = BALANCE.surprises.homa.afterMs;
    }
    if (this.testRun || services.settings.tutorialDone) {
      this.startWaves();
      return;
    }
    this.tutorial = new Tutorial(this, {
      bow: { x: this.hero.bowX, y: this.hero.bowY },
      aim: this.aim,
      collider: this.collider,
      spawnShield: (x, y) => this.waves.spawnOne('shield', x, y),
      showSkip: (cb) => this.hud.showSkip(cb),
      hideSkip: () => this.hud.hideSkip(),
      onDone: (skipped) => {
        this.tutorial = null;
        this.powerIntroPending = !skipped;
        this.startWaves();
      },
    });
  }

  /** Starts the waves and, in the Seljuk era, the caravan-wind clock that runs through them. */
  private startWaves(): void {
    if (this.era.id === 'seljuk') {
      this.sand = new SandCycle(SAND);
      this.sandHintShown = false;
    }
    // Wave 1's job is the pillar: one line before the first shield arrives, so the bank read is
    // taught before it is tested. Like every first-run hint it sits in the corner tip, never
    // under the dotted aim line.
    if (this.era.id === 'khwarazmian' && !this.iceTeachShown) {
      this.iceTeachShown = true;
      this.time.delayedCall(2600, () => {
        if (this.ended || this.defeated) return;
        this.hud.showGuide('ستون یخ می‌لغزد', 'تیر از آن کمانه می‌کند — خط‌چین مسیر را ببین');
      });
    }
    this.waves.start();
    // A player who learned the bow by hand now meets the power orb: one short line, once, after
    // the first wave banner has gone, with the orb ringed so the words have a place to point.
    if (this.powerIntroPending) {
      this.powerIntroPending = false;
      this.time.delayedCall(4200, () => {
        if (this.ended || this.defeated || this.reachedBoss) return;
        this.hud.showGuide('گوی قدرت', 'با ضربه‌های طلایی پُر می‌شود؛ پُر که شد، رویش بزن', 'power');
      });
    }
  }

  /** Shows a first-run boss hint once (see systems/bossGuide). */
  private guideCue(kind: 'intro' | 'barrier' | 'blocked'): void {
    const line = this.bossGuide.take(kind, this.era.id);
    if (line) this.hud.showGuide(line.title, line.sub);
  }

  /** The era's rule and the omen of the day bend the run (never break it). */
  private applyOmen(): void {
    const o = this.omen;
    const m = this.rules;
    setFireMul(m.fireMul ?? 1);
    this.decor.fireMul = m.fireMul ?? 1;
    this.waves.mods = {
      speedMul: m.enemySpeedMul,
      filter: o ? (q) => applyOmenToWave(q, o) : undefined,
    };
    this.world.quiet = m.quietEnemies === true;
    this.projectiles.driftDegPerSec = m.arrowDriftDegPerSec ?? 0;
    this.powerGainMul = m.powerGainMul ?? 1;
    this.flameBowStreak = m.flameBowStreak ?? BALANCE.surprises.flameBow.goldenStreak;
    if (m.chainStart) {
      for (let i = 0; i < m.chainStart; i++) this.hud.group?.raiseChain();
    }
    // A later era announces itself first; the omen follows once that toast has gone.
    const eraToast = this.era.skin !== null;
    if (eraToast) this.hud.showToast(`عصر ${this.era.name} · ${this.era.place}`, this.era.rule);
    if (o) {
      this.time.delayedCall(eraToast ? 2400 : 0, () => {
        this.hud.showToast(`فال امروز: ${o.name}`, o.line);
        services.audio.play('omen');
      });
    }
    // The time of day / season, once the other toasts have gone.
    if (this.mood.id !== 'day') {
      const delay = (eraToast ? 2400 : 0) + (o ? 2400 : 0);
      this.time.delayedCall(delay, () => this.hud.showToast(`حال‌وهوا: ${this.mood.name}`, this.mood.line));
    }
  }

  /**
   * A victory opens the next era; the newly opened era is returned only the first time, so a
   * replay (or a direct `?era=` entry, which never touches the campaign) grants nothing.
   */
  private openNextEra(): EraDef | null {
    const before = unlockedIndex();
    completeEra(this.era);
    const after = unlockedIndex();
    return after > before ? ERAS[after] ?? null : null;
  }

  /** The world's resting saturation: the mood drains colour unless it has its own painted arena. */
  private restDesat(): number {
    return this.moodPainted ? 0 : this.mood.desat;
  }

  /** The colour grade over the run: the era's own light first, else the day's omen. */
  private runGrade(): { top: string; mid: string; bottom: string; alpha: number } | null {
    return this.era.grade ?? this.omen?.grade ?? null;
  }

  update(_time: number, delta: number): void {
    const realMs = Math.min(delta, 50);
    const dt = this.timeCtl.update(realMs);

    if (this.mode === 'title') {
      // A slow drift of the camera over the dusk arena.
      this.titleT += realMs;
      this.placeTitleCamera(Math.sin((this.titleT / FEEL.title.driftMs) * Math.PI * 2) * FEEL.title.driftPx);
    }
    if (this.titleEyes.length) {
      const glow = 0.55 + 0.35 * Math.sin(this.titleT / 700);
      this.titleEyes.forEach((e, i) => {
        const src = this.boss.eyeGlows[i];
        e.setPosition(src.x, src.y).setAlpha(glow * this.boss.silhouette);
      });
    }
    if (this.pendingStart && this.hud.ready && this.hud.revealed) {
      this.pendingStart = false;
      this.startRun();
    }
    const aim = this.aim;
    aim.update(realMs);
    this.tutorial?.update(realMs);
    this.powers.update(realMs);
    this.surprises.update(realMs);
    // The golden imp sheds glitter as it runs; elites gleam.
    for (const e of this.waves.enemies) {
      if (!e.alive) continue;
      if (e.golden && Math.random() < 0.6) this.fx.sparkleAt(e.bodyX, e.bodyY, 50);
      else if (e.elite && Math.random() < 0.25) this.fx.sparkleAt(e.bodyX, e.bodyY - e.hitR, 60);
      if (e.burning && Math.random() < 0.5) this.fx.flameLick(e.bodyX, e.bodyY);
    }
    // A staggered bow (a boulder landed close) can't aim for a moment.
    if (this.staggerLeft > 0) {
      this.staggerLeft -= realMs;
      if (this.staggerLeft <= 0 && this.canAim()) this.aim.enabled = true;
    }
    // Full draw: the world holds its breath (speed lines breathe in).
    const fullDraw = aim.charging && aim.state.charge >= 1 && !aim.cancelling;
    const want = fullDraw ? FEEL.speedlines.alpha * (0.8 + 0.2 * Math.sin(this.runMs / 90)) : 0;
    const ease = Math.min(1, realMs / (fullDraw ? FEEL.speedlines.inMs : FEEL.speedlines.outMs));
    this.speedLines.setAlpha(this.speedLines.alpha + (want - this.speedLines.alpha) * ease);
    if (this.homaAt > 0 && this.runMs >= this.homaAt && this.teamGate() !== 'blocked') {
      this.homaAt = -1;
      this.surprises.flyHoma();
    }
    const golden = aim.charging && aim.state.phase === 'golden';
    if (this.wasGolden && !golden) services.audio.stopHum();
    this.wasGolden = golden;
    if (aim.charging) services.audio.updateDraw(aim.state.charge, golden);
    this.world.aiming = aim.aiming;
    this.world.aimDX = aim.dirX;
    this.world.aimDY = aim.dirY;

    this.atmosphere.update(realMs);
    this.happenings.update(dt, this.mode === 'play' && !this.ended);
    this.decor.update(dt);
    this.ward?.update(dt);
    // The lamp under the aim line flares: the shot that would catch fire, before it is loosed.
    if (this.ward && aim.aiming && !aim.cancelling) {
      this.ward.aimThrough(this.hero.bowX, this.hero.bowY, aim.dirX, aim.dirY);
    }
    this.boss.update(dt);
    this.updateIceCue();
    this.updateElephantCue();
    this.updateSand(dt, realMs);
    // The pillar holds still while a shot is being read or flown: the preview is the flight.
    this.ice?.update(realMs, aim.aiming || this.projectiles.activeCount > 0 || this.finisher !== null);
    this.simorgh.update(dt);
    this.hero.update(realMs, aim);
    this.projectiles.update(dt);
    this.hazards.update(dt);
    this.pickups.update(dt);
    this.volley.update(dt);
    this.runMs += dt;
    this.maybeVolley(dt);
    this.waves.update(dt, this.world);
    this.numbers.update(dt);
    if (this.flight) this.updateFlight(realMs);
    this.fx.update(realMs);
    this.aimView.update(realMs);
    this.debug.update(realMs);
  }

  /**
   * The arrow's world, rebuilt on every query: enemies and hazards are pooled, so one can be
   * replaced inside a frame without the array length changing. Rebuilding into the same array also
   * keeps the per-step allocation small.
   */
  private allTargets(): readonly Target[] {
    const t = this.targets;
    t.length = 0;
    t.push(...this.waves.enemies, ...this.pots, ...this.hazards.targets(), this.boss.barrierTarget, this.boss.target);
    return t;
  }

  // ---------------------------------------------------------------- boss

  private startBossIntro(): void {
    if (this.defeated) return;
    if (this.era.id === 'seljuk') {
      // The Desert Giant carries its own clock; hand the cue over when he rises.
      this.sand = null;
      this.boss.sandCycle.reset();
      this.bossSandHintShown = false;
    }
    this.reachedBoss = true;
    // The Frozen Div freezes the pillar in the bank socket as he rises: one readable bank line
    // for the whole fight, still shown by the same dotted preview the waves taught.
    if (this.ice) {
      this.ice.lock(0);
      this.fx.ring(this.ice.x, this.ice.rect.y + this.ice.rect.h / 2, 0xbfeaff, 0.4, 3, 700);
      services.audio.play('barrierUp', 0.6);
    }
    // Clear skies for the boss: the finale is his, not the weather's.
    this.happenings.calm();
    const I = FEEL.boss.intro;
    const cam = this.cameras.main;
    const { audio } = services;
    this.aim.cancel();
    this.aim.enabled = false;
    // Normally the boss art arrived long ago (fetched during the title); on a very slow network
    // the intro waits briefly, then plays on the placeholder rather than freezing the fight.
    void Promise.race([ensureAtlas(this, 'boss'), new Promise((r) => this.time.delayedCall(2500, r))]).then(() => {
      if (this.defeated || this.ended) return;
      this.playBossIntro(I, cam, audio);
    });
  }

  private playBossIntro(I: typeof FEEL.boss.intro, cam: Phaser.Cameras.Scene2D.Camera, audio: typeof services.audio): void {
    this.atmosphere.darken(I.darken, 600);
    for (const at of I.drumsAtMs) {
      this.time.delayedCall(at, () => {
        audio.play('drum');
        this.cameras.main.shake(120, 0.002);
      });
    }
    cam.zoomTo(I.zoom, I.pushMs, 'Sine.easeInOut');
    cam.pan(DESIGN_W / 2, I.focusY, I.pushMs, 'Sine.easeInOut');
    this.boss.startIntro();
    // After the first time, a tap skips it.
    if (this.testRun || services.settings.bossIntroSeen) {
      this.input.once(Phaser.Input.Events.POINTER_DOWN, () => this.boss.skipIntro());
    }
  }

  /**
   * M6: leaving / minimising the app mid-run must never cost hearts — the run pauses itself
   * (the pause menu freezes the whole world) and waits for the player. Returns true if it did.
   * Re-entry safe: visibilitychange and Telegram's `deactivated` can fire in the same tick.
   */
  private lastAutoPauseAt = 0;

  autoPause(): boolean {
    if (this.mode !== 'play' && this.mode !== 'flying') return false;
    if (this.ended || this.scene.isPaused('Game')) return false;
    if (this.scene.isActive('Pause')) return false;
    if (Date.now() - this.lastAutoPauseAt < 500) return false;
    this.lastAutoPauseAt = Date.now();
    this.scene.launch('Pause');
    return true;
  }

  private wireBoss(): void {
    const { audio, haptics } = services;
    const fx = this.fx;
    const boss = this.boss;
    const I = FEEL.boss.intro;

    boss.onGrowl.add(() => {
      audio.play('growl');
      fx.shake('growl');
    });
    boss.onSlam.add(({ x, y, power }) => {
      // Weight: the bigger the hit, the longer the freeze and the harder the shake.
      const s = I.slamShake;
      this.cameras.main.shake(s.ms * (0.5 + 0.5 * power), s.intensity * power, true);
      this.timeCtl.hitStop(I.slamHitStopMs * power);
      audio.play('slam', power);
      haptics.play('heavy');
      for (let i = -1; i <= 1; i += 2) {
        fx.dustBurst(x + i * 110, y, Math.round(I.dust * power));
        fx.debris(x + i * 110, y - 20, Math.round(I.debris * power * 0.5));
      }
    });
    boss.onRoar.add(({ x, y }) => {
      audio.play('growl');
      audio.play('shockwave');
      this.cameras.main.shake(I.roarShake.ms, I.roarShake.intensity, true);
      this.atmosphere.shockwave(1, 700);
      fx.ring(x, y, 0xfff0d0, 0.5, 9, 700);
      fx.ring(x, y, 0xffb070, 0.3, 6, 900);
    });
    boss.onIntroBar.add(() => {
      // The war elephant and the Desert Giant have no 50% barrier: no marker for a phase that
      // never comes.
      this.hud.showBossBar(this.era.bossName, this.era.id !== 'ghaznavid' && this.era.id !== 'seljuk');
      this.hud.setBossHp(1);
    });
    boss.onIntroDone.add(() => {
      const cam = this.cameras.main;
      cam.zoomTo(1, I.returnMs, 'Sine.easeInOut');
      cam.pan(DESIGN_W / 2, DESIGN_H / 2, I.returnMs, 'Sine.easeInOut');
      this.atmosphere.darken(0, I.returnMs);
      this.collider.setTop(FIGHT_TOP);
      this.aim.enabled = !this.defeated;
      if (!this.testRun) services.settings.markBossIntroSeen();
      this.guideCue('intro');
    });
    boss.onSummonStart.add(() => services.audio.play('summon'));
    boss.onSummon.add((n) => {
      // Late phases call worse things out of the wall.
      const st = boss.brain.state;
      const types: readonly Enemy['type'][] = st === 'phase1'
        ? ['imp']
        : boss.brain.fury
          ? ['imp', 'wraith', 'bomber']
          : ['imp', 'imp', 'bomber'];
      this.waves.summon(n, ARENA.summonPoints, types);
    });
    const sasanian = this.era.id === 'sasanian';
    boss.onBoulder.add(({ x, y, fury }) => {
      services.audio.play('boulder', fury ? 1.3 : 1);
      services.haptics.play('heavy');
      if (sasanian) {
        const left = boss.serpentMouth(0);
        const right = boss.serpentMouth(1);
        const landingY = ARENA.hero.y - 40;
        const spread = fury ? 175 : 140;
        this.hazards.boulder(left.x, left.y, this.hero.x + spread, landingY, 0x78e842);
        this.hazards.boulder(right.x, right.y, this.hero.x - spread, landingY, 0x78e842);
        if (fury) this.hazards.boulder(x, y, this.hero.x, landingY, 0x78e842);
        return;
      }
      const count = fury ? BALANCE.boss.boulders.furyCount : 1;
      for (let i = 0; i < count; i++) {
        const fromX = x + (i === 0 ? -170 : 170) + Phaser.Math.Between(-30, 30);
        const toX = this.hero.x + Phaser.Math.Between(-160, 160);
        this.hazards.boulder(fromX, y + 60, toX, ARENA.hero.y - 40);
      }
    });
    boss.onLowHp.add(() => {
      services.audio.play('growl');
      // خشم خاکستری — ash fury: the last quarter of his life burns hotter.
      const F = FEEL.boss.fury;
      this.atmosphere.applyOmen(vGradientTex(this, 'ui_grad_fury', F.grade.top, F.grade.mid, F.grade.bottom), F.grade.alpha, 800);
      this.hud.bigTitle(sasanian ? 'خشم ماران' : 'خشم خاکستری');
      services.audio.play('battle');
      services.haptics.play('heavy');
      this.time.delayedCall(1500, () => this.atmosphere.applyOmen(this.runGrade() ? 'ui_grad_omen' : null, this.runGrade()?.alpha ?? 0, 900));
    });
    boss.onBarrier.add(({ kind, x, y }) => {
      if (kind === 'form') {
        audio.play('barrierUp');
        this.hud.setBossArmor(true);
        fx.ring(x, y, FEEL.boss.armor.color, 0.4, 3.2, 600);
        this.cameras.main.shake(260, 0.004, true);
        this.guideCue('barrier');
        // Surprise: the Simorgh answers the barrier, once.
        if (FEEL.simorgh.enabled && !this.simorghDone) {
          this.simorghDone = true;
          this.time.delayedCall(FEEL.simorgh.delayMs, () => {
            if (!this.defeated && this.boss.brain.fighting) this.simorgh.fly();
          });
        }
      } else if (kind === 'break') {
        audio.play('barrierBreak');
        this.hud.setBossArmor(false);
        fx.ring(x, y, 0xfff0b0, 0.6, 4, 500);
        this.cameras.main.shake(300, 0.008, true);
        haptics.play('heavy');
      }
    });
    boss.onStun.add((on) => {
      if (on) {
        audio.play('stun');
        this.timeCtl.hitStop(140);
        fx.critFlash();
      }
    });
    boss.onStumble.add(({ x, y }) => {
      audio.play('slam', 0.35);
      fx.dustBurst(x, y + 10, 10);
      fx.shake('step');
    });
    boss.onFinisher.add(() => this.startFinisher());
    boss.onElephant.add((phase) => this.onElephantPhase(phase));
    boss.onSand.add((phase) => this.onBossSandPhase(phase));
    boss.onIcePhase.add((phase) => this.onIceHeartPhase(phase));
  }

  /**
   * The Frozen Div's heart: the thaw is the telegraph, the open window is the test. The cue is a
   * shape (cracks, then shards) plus words, so it reads on a phone without colour alone.
   */
  private onIceHeartPhase(phase: 'sealed' | 'thaw' | 'open'): void {
    const point = this.boss.gemPoint(this.tmp);
    if (phase === 'thaw') {
      services.audio.play('barrierChip', 0.7);
      services.haptics.play('light');
      this.fx.ring(point.x, point.y, 0xbfeaff, 0.4, 3, 520);
      if (!this.iceThawTipShown) {
        this.iceThawTipShown = true;
        this.hud.showGuide('قلب یخی ترک برداشت', 'کمی بعد باز می‌شود — کمانه را از پیش ببین');
      }
      return;
    }
    if (phase === 'open') {
      // The thaw hint described the previous phase. Once the heart opens, only the open window's
      // cue stays on screen; a lingering "it will open in a moment" would contradict it.
      this.hud.clearToast();
      this.hud.clearGuide();
      services.audio.play('barrierUp', 0.8);
      services.haptics.play('medium');
      this.fx.ring(point.x, point.y, 0x9fe8ff, 0.55, 5, 460);
      this.fx.sparkleAt(point.x, point.y, 26);
      // Every window is announced, not only the first: the rhythm is the fight.
      this.surprises.call('قلب یخی باز شد!', point.x, point.y + 150, ['#e8ffff', '#9fe8ff', '#3a8ab0'], 46);
      return;
    }
    services.audio.play('clang', 0.5);
  }

  /**
   * فیل‌دیو جنگی's rhythm: the wind-up is the telegraph and the single hint; the charge drives into
   * the wall; a missed charge drops rubble the player can shoot down; a neck hit crashes him and
   * turns the flank to the player. The heavy camera work is what makes the charge feel like a boss.
   */
  private onElephantPhase(phase: ElephantPhase): void {
    const { audio, haptics } = services;
    const point = this.boss.gemPoint(this.tmp);
    switch (phase) {
      case 'windup':
        audio.play('growl');
        audio.play('drum', 0.7);
        this.cameras.main.shake(240, 0.003, true);
        this.fx.dustBurst(point.x, point.y + 200, 10);
        this.fx.ring(point.x, point.y, 0xffd24a, 0.5, 3, 520);
        if (!this.elephantHintShown) {
          this.elephantHintShown = true;
          this.hud.showGuide('گردن پیل باز شد', 'تیر به گردن بزن تا به دیوار بکوبد');
        }
        break;
      case 'charge':
        audio.play('boulder', 1.1);
        haptics.play('heavy');
        this.timeCtl.hitStop(60);
        this.cameras.main.shake(520, 0.011, true);
        this.fx.ring(point.x, point.y, 0xffb060, 0.55, 4, 420);
        break;
      case 'crash':
        audio.play('slam', 1.2);
        audio.play('stun');
        haptics.play('heavy');
        this.timeCtl.hitStop(120);
        this.cameras.main.shake(420, 0.01, true);
        this.fx.critFlash();
        this.fx.ring(point.x, point.y, 0xffe27a, 0.7, 5, 620);
        this.fx.sparkleAt(point.x, point.y, 40);
        break;
      case 'reel': {
        // The charge hit the wall without the neck: a short opening and falling rubble.
        audio.play('slam', 0.7);
        haptics.play('medium');
        this.cameras.main.shake(320, 0.007, true);
        this.fx.dustBurst(point.x, point.y + 120, 8);
        const landingY = ARENA.hero.y - 70;
        this.hazards.rock(ARENA.walls.left + 190, ARENA.spawnY - 60, this.hero.x - 130, landingY);
        this.hazards.rock(ARENA.walls.right - 190, ARENA.spawnY - 60, this.hero.x + 130, landingY);
        break;
      }
      case 'guard':
        break;
    }
    // The HUD chip answers the phase in the same frame as the arrow that caused it.
    this.updateElephantCue();
  }

  /**
   * The active caravan-wind clock: the wave clock before the boss, the Desert Giant's own after.
   * Returns null outside the Seljuk era, on the result screen, and during cutscenes (the HUD then
   * hides the cue).
   */
  private get activeSand(): SandCycle | null {
    if (this.era.id !== 'seljuk' || this.ended) return null;
    return this.reachedBoss ? this.boss.sandCycle : this.sand;
  }

  private get sandPaused(): boolean {
    return this.mode !== 'play' || this.tutorial !== null || this.finisher !== null || this.rescuing ||
      this.ended || this.defeated || this.boss.inIntro;
  }

  /** Advances the wave clock, pushes wind into the arrows and keeps the vane/HUD in step. */
  private updateSand(dt: number, realMs: number): void {
    const sand = this.sandPaused ? null : this.activeSand;
    if (sand && !this.reachedBoss) {
      for (const p of sand.tick(dt)) this.onSandPhase(p);
    }
    const wind = sand?.wind ?? 0;
    // The wind adds to the day's omen drift instead of replacing it.
    this.projectiles.gustDriftDegPerSec = sand?.driftDegPerSec ?? 0;
    this.caravan?.update(realMs, wind, sand?.phase ?? 'calm');
    this.sandFx?.update(realMs, wind, sand?.phase ?? 'calm');
    if (this.hud?.ready) {
      this.hud.setSand(sand ? sand.phase : null, sand?.phaseProgress ?? 0, wind, (sand?.phaseLeft ?? 0) / 1000);
    }
  }

  /** The wave clock entered a phase: the first warning teaches the rule in one line. */
  private onSandPhase(phase: SandPhase): void {
    switch (phase) {
      case 'warning':
        if (!this.sandHintShown) {
          this.sandHintShown = true;
          this.hud.showGuide('بادِ کاروان می‌آید', 'در طوفان شن تیر کج می‌شود — در آرامش رها کن');
        }
        services.audio.play('whoosh', 0.75);
        services.haptics.play('light');
        this.decor.gust(this, 700);
        this.atmosphere.gust(700);
        break;
      case 'gust':
        this.sandGust(1.15);
        break;
      case 'settle':
        services.audio.play('whoosh', 0.4);
        break;
      case 'calm':
        break;
    }
  }

  /** The Desert Giant's clock entered a phase: the same rule, with the boss's shroud as the cue. */
  private onBossSandPhase(phase: SandPhase): void {
    switch (phase) {
      case 'warning':
        if (!this.bossSandHintShown) {
          this.bossSandHintShown = true;
          this.hud.showGuide('غول در شن فرو رفت', 'باد که خوابید، سینه‌اش را بزن');
        }
        services.audio.play('whoosh', 0.8);
        services.haptics.play('light');
        this.decor.gust(this, 700);
        this.atmosphere.gust(700);
        break;
      case 'gust':
        this.sandGust(1.3);
        break;
      case 'settle':
        services.audio.play('whoosh', 0.45);
        break;
      case 'calm':
        services.haptics.play('tick');
        break;
    }
  }

  /** Shared gust punch: sound, haptics, banners and a short camera shake. */
  private sandGust(volume: number): void {
    services.audio.play('whoosh', volume);
    services.haptics.play('medium');
    this.decor.gust(this, 1500);
    this.atmosphere.gust(1400);
    this.cameras.main.shake(220, 0.0025, true);
  }

  /** Dev / `?qa=1`: the wind cycle, so the mobile smoke can read the safe window and the cue text. */
  private exposeSandForTests(): void {
    if (!import.meta.env.DEV && !new URLSearchParams(window.location.search).has('qa')) return;
    (window as unknown as { __sand?: unknown }).__sand = {
      era: this.era.id,
      phase: () => this.activeSand?.phase ?? 'calm',
      safe: () => this.activeSand?.safe ?? true,
      drift: () => this.projectiles.gustDriftDegPerSec,
      wind: () => this.activeSand?.wind ?? 0,
      left: () => this.activeSand?.phaseLeft ?? 0,
      cue: () => this.hud?.sandCueText ?? '',
      cueVisible: () => this.hud?.sandCueVisible ?? false,
      boss: () => this.reachedBoss,
      hintShown: () => this.sandHintShown,
    };
  }

  /**
   * The heart-window chip follows the fight, not the waves: it appears with the boss and stays
   * under his bar until the run ends. The phase word plus the phase clock is the mobile read;
   * the arena's cracking shell and shards are the same state seen in the world.
   */
  private updateIceCue(): void {
    if (!this.hud?.ready) return;
    const on = this.era.id === 'khwarazmian' && this.reachedBoss && !this.boss.inIntro &&
      this.boss.brain.fighting && !this.ended && !this.defeated;
    this.hud.setIce(on ? this.boss.icePhase : null, this.boss.iceHeart.progress);
  }

  /** The War Elephant Div's barding cycle chip follows the fight, like the ice heart's seal. */
  private updateElephantCue(): void {
    if (!this.hud?.ready) return;
    const on = this.era.id === 'ghaznavid' && this.reachedBoss && !this.boss.inIntro &&
      this.boss.brain.fighting && !this.ended && !this.defeated;
    if (!on) {
      this.hud.setElephant(null);
      return;
    }
    const phase = this.boss.elephantPhase;
    const state = phase === 'windup' || phase === 'charge' ? 'open' : phase === 'crash' || phase === 'reel' ? 'flank' : 'guard';
    this.hud.setElephant(state, this.boss.elephantCycle.phaseProgress);
  }

  /** Dev / `?qa=1`: the frozen pillar and heart, so the mobile smoke can read the bank window. */
  private exposeIceForTests(): void {
    if (!import.meta.env.DEV && !new URLSearchParams(window.location.search).has('qa')) return;
    (window as unknown as { __ice?: unknown }).__ice = {
      era: this.era.id,
      pillarX: () => this.ice?.x ?? 0,
      dock: () => this.ice?.dock ?? -1,
      sliding: () => this.ice?.sliding ?? false,
      locked: () => this.ice?.locked ?? false,
      holding: () => this.ice?.holding ?? false,
      rect: () => (this.ice ? { x: this.ice.rect.x, y: this.ice.rect.y, w: this.ice.rect.w, h: this.ice.rect.h } : null),
      ordinaryPillars: () => this.collider.pillars
        .filter((r) => r !== this.ice?.rect)
        .map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h })),
      heart: () => this.boss.icePhase,
      open: () => this.boss.iceOpen,
      openLeft: () => (this.boss.iceOpen ? this.boss.iceHeart.left : 0),
      cue: () => this.hud?.iceCueText ?? '',
      cueVisible: () => this.hud?.iceCueVisible ?? false,
      bankHint: () => this.aimView.bankOnPillar,
      bankHits: () => this.iceBankHits,
      lastBank: () => this.boss.iceBankHit,
      bossState: () => this.boss.state,
      bossHp: () => this.boss.brain.hp,
      aimPath: () => {
        const out: number[] = [];
        const pv = BALANCE.preview;
        this.collider.tracePath(this.hero.bowX, this.hero.bowY, this.aim.dirX, this.aim.dirY, pv.bounces, pv.maxLength, pv.afterBounceLength, out);
        return out;
      },
      difficulty: () => services.settings.difficulty.id,
      taught: () => this.iceTeachShown,
    };
  }

  /** Dev / `?qa=1`: the elephant cycle, so an automated smoke test can read the telegraph state. */
  private exposeElephantForTests(): void {
    if (!import.meta.env.DEV && !new URLSearchParams(window.location.search).has('qa')) return;
    (window as unknown as { __elephant?: unknown }).__elephant = {
      era: this.era.id,
      phase: () => this.boss?.elephantPhase ?? 'guard',
      open: () => this.boss?.elephantOpen ?? false,
      flank: () => this.boss?.elephantFlank ?? false,
      hintShown: () => this.elephantHintShown,
      cycle: () => this.boss?.elephantCycle.phaseLeft ?? 0,
      cue: () => this.hud?.elephantCueText ?? '',
      cueVisible: () => this.hud?.elephantCueVisible ?? false,
      guideShown: () => this.bossGuide.wasShown('intro'),
    };
  }

  // ---------------------------------------------------------------- the library's lamps

  /** The flames an arrow can cross: braziers, plus the era's lamps (dark ones can be relit). */
  private rebuildFireZones(): void {
    this.fireZones.length = 0;
    for (const f of this.decor.ignitionFlames()) this.fireZones.push({ x: f.x, y: f.y, r: ARENA.fireRadius });
    if (this.library) for (const z of this.library.zones()) this.fireZones.push(z);
  }

  /** Dev / `?qa=1`: the lamp and weak-point state, so an automated layout test can drive it. */
  private exposeWardForTests(): void {
    if (!import.meta.env.DEV && !new URLSearchParams(window.location.search).has('qa')) return;
    (window as unknown as { __ward?: unknown }).__ward = {
      era: this.era.id,
      lamps: () => this.ward?.lampStates ?? [],
      snuff: () => this.ward?.debugSnuff() ?? -1,
      expose: () => this.ward?.ignite(),
      weakOpen: () => this.boss.weakOpen,
      bossState: () => this.boss.state,
      zones: () => this.fireZones.length,
    };
  }

  // ---------------------------------------------------------------- arrows

  private onArrowHit(e: HitEvent): void {
    const { audio, haptics } = services;
    const fx = this.fx;
    const boss = this.boss;

    // A pot breaks itself and lets the arrow fly on: it still counts as a hit (the combo climbs),
    // and its own break effect/loot is handled by potBreak.
    if (e.target instanceof Pot) {
      this.setCombo(this.combo + 1);
      return;
    }
    // Rocks and boulders: sparks and (for the big ones) the intercept handled its own fanfare.
    if (this.hazards.owns(e.target)) {
      fx.hitSparks(e.x, e.y, e.crit, 0xd8d8e0);
      if (e.outcome !== 'blocked') {
        this.setCombo(this.combo + 1);
        fx.shake('hit');
        audio.play('hit');
      }
      return;
    }

    if (e.target === boss.barrierTarget) {
      if (e.outcome === 'burn') {
        // The flame bursts on the ward and burns the parchment off his ink heart: the Library's
        // whole loop (fire → open heart → an arrow through the gem) starts here. It counts as a
        // hit (see HitOutcome), so opening the heart never breaks the combo.
        this.ward?.ignite();
        this.setCombo(this.combo + 1);
        fx.flameLick(e.x, e.y);
        fx.hitSparks(e.x, e.y, true, FEEL.fire.arrowTint);
        audio.play('fireHit');
        haptics.play('medium');
      } else if (e.outcome === 'blocked') {
        // Uncharged arrows bounce off the ward: the first one gets the short reminder. The
        // Library has its own rule: a plain arrow only says that a fire arrow opens the heart.
        if (this.era.id === 'samanid') {
          if (!this.boss.weakOpen) this.ward?.armourTip();
        } else {
          this.guideCue('blocked');
        }
        fx.clang(e.x, e.y);
        fx.shake('hit');
        audio.play('clang');
        haptics.play('light');
      } else {
        audio.play('barrierChip');
        fx.hitSparks(e.x, e.y, true, FEEL.boss.armor.color);
      }
      return;
    }

    if (e.target === boss.target) {
      if (e.outcome === 'blocked') {
        fx.clang(e.x, e.y);
        audio.play('clang');
        if (this.era.id === 'samanid') {
          // An arrow on his body (not the gem) while the heart is open would contradict the tip.
          if (!this.boss.weakOpen) this.ward?.armourTip();
        } else {
          this.guideCue('blocked');
        }
        return;
      }
      // A fire arrow burns the parchment off his ink heart: the only way through his armour.
      if (e.fire) this.ward?.ignite();
      this.bossDamage += e.damage;
      this.damageDealt += e.damage;
      this.hud.setBossHp(boss.brain.hpPct);
      this.feedGroup(e.x, e.y, e.damage, e.crit, false);
      if (e.crit) this.gainPower('golden', e.x, e.y);
      this.setCombo(this.combo + 1);
      const gem = boss.gemHit;
      const big = gem && e.crit;
      this.numbers.spawn(e.x, e.y - 40, e.damage, e.crit || gem);
      fx.hitSparks(e.x, e.y, e.crit, gem ? 0xff4a2a : 0xfff0d0);
      audio.play('bossHit', big ? 1.4 : 1);
      if (boss.weakHit) {
        // The open ink heart took the shot: make it unmistakable.
        fx.ring(e.x, e.y, 0xffb060, 5, 1, 420);
        fx.sparkleAt(e.x, e.y, 40);
        this.hud.showGuide('قلب جوهری سوخت', 'دیو مبهوت شد — فرصت را از دست نده');
      }
      if (boss.iceBankHit) {
        // The Frozen Div's payoff: the bank shot landed in the open heart.
        this.iceBankHits++;
        fx.ring(e.x, e.y, 0x9fe8ff, 0.6, 4, 520);
        fx.ring(e.x, e.y, 0xffffff, 0.35, 2.5, 380);
        fx.sparkleAt(e.x, e.y, 48);
        this.surprises.call('کمانهٔ یخی!', e.x, e.y - 130, ['#e8ffff', '#9fe8ff', '#3a8ab0'], 54);
        services.audio.play('crit', 1.2);
        services.haptics.play('heavy');
        if (!this.iceBankTipShown) {
          this.iceBankTipShown = true;
          this.hud.showGuide('کمانه نشست', 'تیر کمانه‌ای سه برابر می‌زند — پنجره را طولانی می‌کند');
        }
      }
      if (big) {
        const R = FEEL.boss.recoil;
        this.timeCtl.hitStop(R.hitStopMs);
        this.cameras.main.shake(R.shake.ms, R.shake.intensity, true);
        fx.critFlash();
        audio.play('crit');
        haptics.play('heavy');
      } else if (e.crit) {
        fx.hitStop();
        fx.shake('crit');
        audio.play('crit');
        haptics.play('medium');
      } else {
        fx.shake('hit');
      }
      return;
    }

    const t = e.target as Enemy;
    if (e.outcome === 'blocked') {
      if (t.armored && !this.armorTipShown) {
        this.armorTipShown = true;
        const ghaznavid = this.era.id === 'ghaznavid';
        this.hud.showGuide(
          ghaznavid ? 'سپر آهنین' : 'زرهٔ ساسانی',
          ghaznavid ? 'تیر طلایی از آن می‌گذرد' : 'تا درخشش طلایی کمان نگه دار، بعد رها کن',
        );
      }
      fx.clang(t.shieldX, t.shieldY);
      fx.shake('hit');
      audio.play('clang');
      haptics.play('light');
      return;
    }
    if (e.outcome === 'pass') return;

    this.numbers.spawn(t.hitX, t.hitY - t.hitR - 20, e.damage, e.crit);
    this.damageDealt += e.damage;
    fx.hitSparks(e.x, e.y, e.crit, t.color);
    this.feedGroup(e.x, e.y, e.damage, e.crit, e.outcome === 'kill');
    if (e.crit) this.gainPower('golden', e.x, e.y);
    if (e.outcome === 'kill') {
      this.gainPower('kill', e.x, e.y);
    }
    this.setCombo(this.combo + 1);
    if (e.outcome === 'kill') {
      this.creditEnemyKill(t);
    }
    if (e.crit) {
      fx.hitStop();
      fx.shake('crit');
      fx.critFlash();
      this.punchCamera();
      audio.play('crit');
      haptics.play('medium');
    } else {
      fx.shake('hit');
      audio.play('hit');
    }
  }

  /** Everything a dead enemy owes its killer (shared by arrows, blasts, burns and boulders). */
  private creditEnemyKill(t: Enemy): void {
    this.kills++;
    this.fx.swirl(t.bodyX, t.bodyY, FEEL.particles.deathSmoke, 30);
    this.fx.sparkles(t.bodyX, t.bodyY);
    this.fx.coinBurst(t.bodyX, t.bodyY, this.combo);
    this.fx.shake('kill');
    services.audio.play('kill');
    services.haptics.play('heavy');
    if (t.golden) this.goldenImpCaught(t);
    if (t.elite) {
      this.bonusScore += BALANCE.elite.scoreBonus;
      this.pickups.drop(BALANCE.elite.drop, t.bodyX, t.bodyY);
    }
  }

  /** The player's damage flows to the group Div as a gold stream from the hit point. */
  private feedGroup(x: number, y: number, damage: number, crit: boolean, kill: boolean, motes = 0): void {
    const p = this.toScreen(x, y);
    this.hud.playerDamage(p.x, p.y, damage, crit, kill, motes);
  }

  /** World → HUD (screen) px, through the camera's zoom and scroll. */
  private toScreen(x: number, y: number): Point {
    const cam = this.cameras.main;
    return { x: (x - cam.worldView.x) * cam.zoom, y: (y - cam.worldView.y) * cam.zoom };
  }

  private onArrowEnd(e: ArrowEndEvent): void {
    if ((e.kind === 'top' && e.y >= ARENA.walls.top - 20) || e.kind === 'pillar' || e.kind === 'wall') {
      this.fx.absorb(e.x, e.y);
      services.audio.play('absorb');
    }
    // One arrow, two (or more) enemies; a kill after a ricochet.
    if (e.kills >= 2) this.moments.count('doubleKills');
    if (e.kills >= 1 && e.bounces >= 1) this.moments.count('ricochets');
    // An arrow that hit nothing breaks the streak.
    if (e.hits === 0) this.setCombo(0);
    else if (this.surprises.trickShot(e.kills, e.bounces, e.x, e.y)) this.gainPower('trickShot', e.x, e.y);
  }

  private setCombo(n: number): void {
    if (n > this.combo && this.meter.combo(n) > 0) this.hud.powerSpark(this.hero.bowX, this.hero.bowY);
    this.combo = n;
    this.bestCombo = Math.max(this.bestCombo, n);
    this.hud.setCombo(n);
    // Words that land as the combo climbs: تیغ → تندر → طوفان → افسانه → درفش.
    for (const [v, word] of FEEL.combo.words) {
      if (n === v) {
        this.comboWord(word, v);
        break;
      }
    }
  }

  private comboWord(word: string, tier: number): void {
    const big = tier >= 20;
    this.surprises.call(word, 360, 580, big ? ['#fff6d8', '#ffd24a', '#c98a24'] : ['#ffe8c0', '#ff9a3a', '#c05010'], 54 + tier);
    services.audio.play('comboWord', Math.min(1.5, 0.8 + tier / 30));
    services.haptics.play('medium');
    if (big) {
      this.fx.critFlash();
      this.timeCtl.slowMo(0.45, 420);
      const p = this.toScreen(this.hero.bowX, this.hero.bowY);
      this.fx.sparkles(p.x, p.y);
    }
  }

  /** A tiny zoom punch toward the hit (skipped while the camera is busy with a cutscene). */
  private punchCamera(): void {
    const cam = this.cameras.main;
    if (this.mode !== 'play' || this.boss.inIntro || this.finisher || this.flight) return;
    const z0 = cam.zoom;
    this.tweens.killTweensOf(cam);
    this.tweens.add({
      targets: cam, zoom: z0 * FEEL.punch.zoom, duration: FEEL.punch.ms, ease: 'Sine.easeOut',
      onComplete: () => this.tweens.add({ targets: cam, zoom: z0, duration: FEEL.punch.backMs, ease: 'Sine.easeInOut' }),
    });
  }

  // ---------------------------------------------------------------- the Arrow of Arash

  private startFinisher(): void {
    if (this.defeated || this.won || this.finisher) return;
    const F = FEEL.finisher;
    const { audio } = services;
    this.aim.cancel();
    this.aim.enabled = false;
    audio.stopDraw();
    audio.stopHum();
    // The world holds its breath: slow, grey, darker. The boss strains mid-roar.
    this.timeCtl.slowMo(F.slowMo, 1e9);
    this.atmosphere.desaturate(F.desaturate, 700);
    this.atmosphere.darken(F.darken, 700);
    audio.play('drum', 0.8);
    const cam = this.cameras.main;
    cam.zoomTo(1, 300);
    cam.pan(DESIGN_W / 2, DESIGN_H / 2, 300);

    this.hud.dismissToasts();
    this.finisher = new TeamFinisher(this.hud, FINISHERS.arash, this.hud.finisherMembers(), {
      bufferIntroTouch: this.era.id === 'seljuk',
      ringCenter: () => ({ x: this.hero.x, y: this.hero.y - F.ringLift }),
      onProgress: (k) => this.hero.setBlazing(k * 0.5),
      onReady: () => {
        this.hero.setBlazing(1);
        audio.startChoir();
        this.fx.goldenBurst(this.hero.bowX, this.hero.bowY);
        this.cameras.main.shake(300, 0.003, true);
      },
      onRelease: (full) => {
        const fin = this.finisher;
        this.time.delayedCall(420, () => fin?.destroy());
        this.finisher = null;
        this.launchFinisherArrow(full);
      },
    });
  }

  private launchFinisherArrow(full: boolean): void {
    const F = FEEL.finisher;
    const { audio, haptics } = services;
    this.hero.releaseBlazing();
    audio.stopChoir(0.8);
    audio.play('arrowLaunch');
    haptics.play('heavy');
    const x0 = this.hero.bowX;
    const y0 = this.hero.bowY;
    const scale = BALANCE.arrow.scale * (full ? F.arrowScale : 1.2);
    const arrow = this.add.image(x0, y0, 'arrow').setScale(scale).setTint(0xfff0b0).setDepth(DEPTH.arrows + 2);
    const glow = this.add.image(x0, y0, 'fx_glow').setTint(0xffd24a).setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(DEPTH.arrows + 1).setScale(full ? 3 : 1.6);
    const beam = this.add.image(x0, y0, 'fx_beam').setOrigin(0.5, 1).setTint(0xffd878).setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(DEPTH.arrows).setAlpha(full ? 0.9 : 0.5);
    if (full && this.atmosphere.fxAllowed) arrow.preFX?.addGlow(0xffe070, 6, 0, false, 0.1, 16);
    this.flight = { t: 0, ms: full ? F.flightMs : F.earlyFlightMs, full, x0, y0, arrow, glow, beam, carry: 0, lastX: x0, lastY: y0 };
    // Colour flows back into the world behind the arrow.
    this.atmosphere.desaturate(this.restDesat(), full ? F.flightMs : 300);
    this.atmosphere.darken(full ? 0.1 : 0, 600);
  }

  private updateFlight(realMs: number): void {
    const f = this.flight!;
    const F = FEEL.finisher;
    f.t += realMs;
    const k = Math.min(1, f.t / f.ms);
    const target = this.boss.gemPoint(this.tmp);
    // Slow start, then it gathers speed (slow motion for the world, not for the arrow's resolve).
    const e = f.full ? easeInCubic(k) * 0.7 + k * 0.3 : easeInOutSine(k);
    const x = f.x0 + (target.x - f.x0) * e;
    const y = f.y0 + (target.y - f.y0) * e;
    const rot = Math.atan2(target.y - f.y0, target.x - f.x0);
    f.arrow.setPosition(x, y).setRotation(rot);
    f.glow.setPosition(x, y).setScale((f.full ? 3 : 1.6) + Math.sin(f.t / 40) * 0.3);
    const len = Math.hypot(x - f.x0, y - f.y0);
    f.beam.setPosition(x, y).setRotation(rot + Math.PI / 2).setDisplaySize(f.full ? 110 : 40, Math.max(1, len));
    f.carry = this.fx.trail(f.lastX, f.lastY, x, y, true, f.carry);
    f.lastX = x;
    f.lastY = y;
    if (f.full) {
      // The camera rides with the arrow.
      const cam = this.cameras.main;
      cam.setZoom(1 + (F.camZoom - 1) * Math.sin(Math.min(1, k * 1.2) * Math.PI * 0.5));
      cam.centerOn(DESIGN_W / 2, DESIGN_H / 2 + (y - DESIGN_H / 2) * 0.8);
    }
    if (k >= 1) this.finisherImpact(f);
  }

  private finisherImpact(f: Flight): void {
    const F = FEEL.finisher;
    const { audio, haptics } = services;
    const fx = this.fx;
    this.flight = null;
    f.arrow.destroy();
    f.glow.destroy();
    this.tweens.add({ targets: f.beam, alpha: 0, duration: 500, onComplete: () => f.beam.destroy() });
    const gem = this.boss.gemPoint({ x: 0, y: 0 });

    const hpBefore = this.boss.brain.hp;
    if (!f.full) {
      // Too early: it wounds him, but the fight goes on and the moment will come again.
      this.boss.finisherResult(false);
      const wound = hpBefore - this.boss.brain.hp;
      this.bossDamage += wound;
      this.damageDealt += wound;
      this.feedGroup(gem.x, gem.y, wound, true, false, FEEL.stream.critMotes * 2);
      this.hud.setBossHp(this.boss.brain.hpPct);
      this.timeCtl.slowMo(1, 0);
      fx.critFlash();
      fx.hitSparks(gem.x, gem.y, true, 0xffd24a);
      audio.play('bossHit', 1.5);
      this.cameras.main.shake(300, 0.01, true);
      this.atmosphere.darken(0, 400);
      this.aim.enabled = !this.defeated;
      return;
    }

    // Full: time stops for a beat in a white flash, then he breaks into light.
    this.won = true;
    this.boss.finisherResult(true);
    // The whole group's arrow: its blow pours into the group bar as a river of gold.
    this.bossDamage += hpBefore;
    this.damageDealt += hpBefore;
    this.feedGroup(gem.x, gem.y, hpBefore, true, true, 24);
    this.hud.setBossHp(0);
    this.timeCtl.hitStop(F.freezeMs);
    fx.flashTo(F.flash.alpha, F.flash.ms);
    haptics.play('heavy');
    audio.play('crit');
    this.time.delayedCall(F.freezeMs, () => {
      this.timeCtl.slowMo(1, 0);
      this.boss.shatter();
      audio.play('shatter');
      audio.play('shockwave', 1.4);
      this.atmosphere.shockwave(2, F.shockwaveMs);
      fx.ring(gem.x, gem.y, 0xffffff, 0.5, 30, F.shockwaveMs);
      fx.ring(gem.x, gem.y, 0xffd24a, 0.3, 22, F.shockwaveMs * 1.2);
      for (let i = 0; i < 4; i++) {
        fx.sparkles(gem.x, gem.y);
        fx.coinBurst(gem.x + (i - 1.5) * 60, gem.y, 12);
      }
      this.cameras.main.shake(700, 0.012, true);
      this.waves.clearAll(gem.x, gem.y, 1.6);
      this.atmosphere.flood(F.floodMs);
      this.boss.healWall(F.floodMs);
      this.hud.hideBossBar();
      this.hud.clearCombo();
      const cam = this.cameras.main;
      cam.zoomTo(1, 1200, 'Sine.easeInOut');
      cam.pan(DESIGN_W / 2, DESIGN_H / 2, 1200, 'Sine.easeInOut');
    });
    this.time.delayedCall(F.freezeMs + F.victoryTitleAtMs, () => {
      this.hud.bigTitle('پیروزی لشکر!');
      audio.play('victory');
    });
    this.time.delayedCall(F.freezeMs + F.panelAtMs, () => {
      void this.finishRun(true);
    });
  }

  // ---------------------------------------------------------------- waves

  private announceWave(w: WaveInfo): void {
    const n = w.index + 1;
    this.hud.showToast(`موج ${faDigits(String(n))}`, `از ${faDigits(String(w.total))} موج`);
    services.audio.play('wave');
  }

  /**
   * Between two waves the world holds still and three blessings are laid out (BlessingScene pauses
   * the run). Never after the last wave: the White Div rises there. A run never repeats a blessing.
   */
  private offerBlessing(w: WaveInfo): void {
    if (this.mode !== 'play' || this.tutorial || this.testRun || this.ended || this.defeated || this.reachedBoss) return;
    if (w.index >= w.total - 1) return;
    const pool = BLESSINGS.filter((b) => !this.blessingsTaken.includes(b.kind));
    if (pool.length === 0) return;
    // After the last offer there is no page left for a reroll to turn over.
    this.blessingOffersLeft = Math.max(0, w.total - 2 - w.index);
    this.scene.launch('Blessing', {
      pool,
      blessings: pickBlessings(pool, 3),
      rerolls: this.blessingRerolls,
      onPick: (kind: BlessingKind) => this.takeBlessing(kind),
      onReroll: () => { this.blessingRerolls = Math.max(0, this.blessingRerolls - 1); },
    });
  }

  /** The chosen blessing lands as the run resumes behind it. */
  private takeBlessing(kind: BlessingKind): void {
    const b = BLESSINGS.find((x) => x.kind === kind);
    if (!b || this.blessingsTaken.includes(kind)) return;
    this.blessingsTaken.push(kind);
    switch (kind) {
      case 'heart':
        if (this.hearts < services.settings.difficulty.hearts) {
          this.hearts++;
          this.hud.setHearts(this.hearts);
        } else {
          this.bonusScore += WASTE_SCORE.heart;
        }
        break;
      case 'quiver': {
        // The quiver has a cap: whatever does not fit still pays score (never a wasted pick).
        const g = quiverGain(this.tripleShots, BALANCE.triple.charges, BALANCE.triple.max);
        this.tripleShots = g.next;
        this.hud.setTriple(this.tripleShots);
        this.bonusScore += g.wasted * WASTE_SCORE.quiver;
        break;
      }
      case 'power':
        // A full orb cannot take the fill: pay the score instead.
        if (this.meter.full) {
          this.bonusScore += WASTE_SCORE.power;
        } else {
          this.meter.fill();
          this.hud.powerSpark(this.hero.bowX, this.hero.bowY);
        }
        break;
      case 'flame':
        this.hero.flameBow(BALANCE.surprises.flameBow.ms * 2);
        break;
      case 'fortune':
        this.bonusScore += 600;
        this.fx.coinBurst(this.hero.bowX, this.hero.bowY - 60, 18);
        break;
      case 'feather':
        // The Simorgh's power may already have put a feather on the bow: pay instead of stacking.
        if (this.hero.feathered) {
          this.bonusScore += WASTE_SCORE.feather;
        } else {
          this.hero.setFeather(true);
          this.fx.goldenBurst(this.hero.bowX, this.hero.bowY);
        }
        break;
      case 'heavy':
        this.arrowDamageMul *= 1.15;
        break;
      case 'pierce':
        this.extraPierce += 1;
        break;
      case 'bounce':
        this.projectiles.maxBounces += 1;
        break;
      case 'ward':
        this.hero.ward(600000);
        break;
      case 'steady':
        this.steady = true;
        break;
      case 'eagleEye':
        this.blessingPowerMul *= 1.25;
        break;
      case 'reroll':
        if (this.blessingOffersLeft > 0) this.blessingRerolls += 1;
        else this.bonusScore += WASTE_SCORE.reroll;
        break;
    }
    services.audio.play(BLESSING_SFX[kind]);
    this.hud.showToast(`برکت: ${b.name}`, b.line);
    this.surprises.call(b.name, DESIGN_W / 2, 620, ['#fff6d8', '#ffd24a', '#c98a24'], 58);
    // A completed pair wakes its named synergy, once per run.
    for (const s of synergiesFor(this.blessingsTaken)) {
      if (this.synergies.includes(s.id)) continue;
      this.synergies.push(s.id);
      this.hud.showToast(`سینرژی: ${s.name}`, s.line);
      this.surprises.call(s.name, DESIGN_W / 2, 620, ['#e8fff8', '#7affd8', '#2a9a80'], 54);
      services.audio.play('comboWord', 1.2);
    }
  }

  private hasSynergy(id: SynergyId): boolean {
    return this.synergies.includes(id);
  }

  // ---------------------------------------------------------------- enemy hooks

  spawned(e: Enemy): void {
    this.fx.swirl(e.bodyX, e.bodyY, FEEL.particles.spawnSmoke, 34);
    services.audio.play('spawn');
    // Surprise: at a big combo, a fresh imp may take one look at the carnage and run.
    const F = BALANCE.surprises.fleeing;
    if (FEEL.surprises.fleeing.enabled && e.type === 'imp' && !e.golden && this.combo >= F.combo && Math.random() < F.chance) {
      this.time.delayedCall(1100, () => {
        if (e.flee()) this.surprises.alarm(e);
      });
    }
  }

  step(e: Enemy): void {
    this.fx.stepDust(e.x, e.y);
    this.fx.shake('step');
    services.audio.play('step', 0.6);
  }

  escaped(e: Enemy): void {
    if (e.golden) this.surprises.call('از دستت در رفت!', DESIGN_W / 2, FEEL.surprises.goldenImp.y - 120, ['#fff4e0', '#ffd0a0', '#c07030'], 46);
  }

  taunt(): void {
    services.audio.play('taunt');
  }

  bang(e: Enemy): void {
    this.fx.clang(e.shieldX, e.shieldY);
    services.audio.play('bang');
  }

  shieldRaised(): void {
    services.audio.play('raise');
  }

  lungeStart(): void {
    services.audio.play('lunge');
  }

  // ---------------------------------------------------------------- new enemy hooks (M6)

  windup(e: Enemy): void {
    services.audio.play('sling');
    this.fx.sparkleAt(e.x + 30, e.y - 150, 42);
  }

  lob(e: Enemy, fromX: number, fromY: number, toX: number, toY: number): void {
    void e;
    this.hazards.rock(fromX, fromY, toX, toY);
    services.audio.play('lob', 0.8);
  }

  exploded(e: Enemy, x: number, y: number): void {
    this.bomberBoom(e, x, y);
  }

  burnTick(e: Enemy, damage: number, killed: boolean): void {
    this.damageDealt += damage;
    this.numbers.spawn(e.hitX, e.hitY - e.hitR - 16, damage, false);
    this.feedGroup(e.hitX, e.hitY, damage, false, killed);
    this.fx.flameLick(e.bodyX, e.bodyY);
    if (killed) {
      this.moments.count('fireKills');
      this.creditEnemyKill(e);
    }
  }

  /** The bomber's cauldron goes up: a green flash, and everyone nearby pays for it. */
  private bomberBoom(e: Enemy, x: number, y: number): void {
    const B = BALANCE.enemies.bomber.boom;
    const fx = this.fx;
    const mul = this.rules.fireMul ?? 1;
    const radius = B.radius * (1 + (mul - 1) * 0.25);
    services.audio.play('boom');
    services.haptics.play('heavy');
    fx.flashTo(FEEL.fire.boom.flash, 300);
    fx.shake('boom');
    fx.ring(x, y, 0x8aff4a, FEEL.fire.boom.ringFrom, FEEL.fire.boom.ringTo, FEEL.fire.boom.ringMs);
    fx.ring(x, y, 0xffe08a, 0.3, FEEL.fire.boom.ringTo * 0.7, FEEL.fire.boom.ringMs * 1.2);
    fx.dustBurst(x, y, 22);
    fx.debris(x, y, 14);
    fx.swirl(x, y, 30);
    this.timeCtl.hitStop(90);
    this.punchCamera();
    // The bomber itself
    this.kills++;
    this.fx.coinBurst(x, y, 4);
    if (e.elite) {
      this.bonusScore += BALANCE.elite.scoreBonus;
      this.pickups.drop(BALANCE.elite.drop, x, y);
    }
    // …and everyone caught in the blast (fire damage: shields don't care, bombers chain).
    for (const other of this.waves.enemies) {
      if (other === e || !other.alive || !other.hittable) continue;
      if (Math.hypot(other.bodyX - x, other.bodyY - y) > radius) continue;
      const outcome = other.receiveArrow({ damage: B.damage, crit: false, fire: true, x, y: other.hitY, dirX: Math.sign(other.x - x) || 1, dirY: 0, bounces: 0 });
      if (outcome === 'hit' || outcome === 'kill') {
        this.damageDealt += B.damage;
        this.numbers.spawn(other.hitX, other.hitY - other.hitR - 16, B.damage, false);
        this.feedGroup(other.hitX, other.hitY, B.damage, false, outcome === 'kill');
      }
      if (outcome === 'kill') {
        this.moments.count('bombChains');
        this.creditEnemyKill(other);
      }
    }
  }

  /** A boulder landed: crush what's under it, stagger the bow if it landed close. */
  private boulderLands(x: number, y: number, nearHero: boolean): void {
    const B = BALANCE.boss.boulders;
    for (const e of this.waves.enemies) {
      if (!e.alive || !e.hittable) continue;
      if (Math.hypot(e.x - x, e.y - y) > B.crushRadius) continue;
      if (e.crush(B.crushDamage)) {
        this.moments.count('crushes');
        this.damageDealt += B.crushDamage;
        this.feedGroup(e.hitX, e.hitY, B.crushDamage, true, true);
        this.surprises.call('له شد!', e.bodyX, e.bodyY - 120, ['#fff0d8', '#ffb070', '#c05010'], 52);
        this.creditEnemyKill(e);
      }
    }
    if (nearHero) this.staggerBow(B.heroStaggerMs);
  }

  /** A rock or boulder shot out of the air. */
  private hazardIntercepted(kind: 'rock' | 'boulder', x: number, y: number): void {
    const fx = this.fx;
    fx.hitSparks(x, y, true, 0xd8d8e0);
    fx.debris(x, y, kind === 'boulder' ? 16 : 6);
    fx.sparkles(x, y);
    services.audio.play('intercept');
    services.haptics.play('medium');
    this.moments.count('intercepts');
    this.moments.log.boulders += kind === 'boulder' ? 1 : 0;
    if (kind === 'boulder') {
      fx.hitStop();
      fx.shake('crit');
      fx.critFlash();
      this.surprises.call('سنگ را شکست!', x, y - 100, ['#fff6d8', '#ffd24a', '#c98a24'], 54);
      this.gainPower('trickShot', x, y);
    } else {
      this.gainPower('trickShot', x, y);
    }
  }

  /** A pot gives up its secret. */
  private potBreak(pot: Pot, x: number, y: number): void {
    this.fx.dustBurst(x, y, FEEL.pots.shards);
    this.fx.debris(x, y, Math.round(FEEL.pots.shards * 0.7));
    services.audio.play('potShatter');
    this.pickups.drop(pot.loot, x, y);
  }

  /** The bow is thrown off (a rock or boulder landed close): no aiming for a beat, never a heart. */
  private staggerBow(ms: number): void {
    if (this.defeated || this.won) return;
    // «پایداری»: a rock can still shake the screen, but it no longer throws the bow off.
    if (this.steady) {
      this.fx.shake('hit');
      services.audio.play('stagger', 0.5);
      return;
    }
    this.staggerLeft = Math.max(this.staggerLeft, ms);
    this.aim.cancel();
    this.aim.enabled = false;
    this.hero.hurt();
    this.fx.shake('hurt');
    services.audio.play('stagger');
    services.haptics.play('heavy');
  }

  reachedHero(): void {
    this.fx.swirl(this.world.heroX, this.world.heroY, FEEL.particles.lungeSmoke, 50);
    this.damageHero();
  }

  // ---------------------------------------------------------------- hero damage

  private damageHero(): void {
    if (this.defeated || this.won || this.hero.invulnerable || this.finisher || this.flight || this.rescuing) return;
    if (this.hero.consumeWard()) {
      // The Simorgh's ward turns the blow away; «جانِ سیمرغ» makes the burst restore a heart.
      if (this.hasSynergy('simorgh') && this.hearts < services.settings.difficulty.hearts) {
        this.hearts++;
        this.hud.setHearts(this.hearts);
        services.audio.play('heartFill');
      }
      services.audio.play('barrierBreak');
      services.haptics.play('medium');
      this.fx.shake('hit');
      return;
    }
    if (this.tutorial) {
      // Learning is free: a lunge during the tutorial only staggers the hero.
      this.hero.hurt();
      this.fx.shake('hit');
      services.audio.play('hurt');
      return;
    }
    const { audio, haptics } = services;
    this.hero.hurt();
    this.fx.shake('hurt');
    audio.play('hurt');
    haptics.play('heavy');
    this.hearts--;
    this.heartsLost++;
    this.hud.setHearts(this.hearts);
    this.setCombo(0);
    if (this.hearts <= 0 && !this.startRescue()) this.lose();
  }

  // ---------------------------------------------------------------- یاری هم‌رزم (rescue)

  /** The first time the last heart goes: a teammate's spirit comes to revive the hero. */
  private startRescue(): boolean {
    if (!FEEL.rescue.enabled || this.rescueUsed) return false;
    const pos = this.toScreen(this.hero.x, this.hero.y - 60);
    if (!this.hud.startRescue(pos, () => this.revive(), () => this.rescueDone())) return false;
    this.rescueUsed = true;
    this.rescuing = true;
    this.aim.cancel();
    this.aim.enabled = false;
    services.audio.stopDraw();
    services.audio.stopHum();
    this.timeCtl.slowMo(FEEL.rescue.slowMo, 1e9);
    this.atmosphere.desaturate(0.55, 400);
    return true;
  }

  private revive(): void {
    const R = BALANCE.rescue;
    const fx = this.fx;
    const x = this.hero.x;
    const y = this.hero.y - 120;
    this.hearts = R.hearts;
    this.hud.setHearts(this.hearts);
    this.hero.revive(R.shieldMs);
    this.timeCtl.slowMo(1, 0);
    this.atmosphere.desaturate(this.restDesat(), 600);
    this.atmosphere.shockwave(1, 700);
    fx.flashTo(0.3, 400);
    fx.ring(x, y, 0xffd24a, 0.4, 9, 800);
    fx.ring(x, y, 0xffffff, 0.3, 6, 600);
    fx.sparkles(x, y);
    fx.coinBurst(x, y, 6);
    this.waves.clearNear(this.hero.x, this.hero.y, R.clearRadius, FEEL.rescue.shockPxPerMs);
    this.cameras.main.shake(300, 0.006, true);
    services.audio.play('shockwave', 0.8);
    services.haptics.play('heavy');
  }

  private rescueDone(): void {
    this.rescuing = false;
    this.aim.enabled = this.canAim();
  }

  /** Whether the player may aim right now (no cutscene, finisher, rescue or power in the way). */
  private canAim(): boolean {
    const st = this.boss.brain.state;
    return this.mode === 'play' && !this.defeated && !this.won && !this.finisher && !this.flight && !this.rescuing &&
      st !== 'intro' && st !== 'finisher';
  }

  // ---------------------------------------------------------------- school powers

  /** The power meter, for the HUD's orb. */
  get powerValue(): number {
    return this.meter.value;
  }

  /** The orb shows in play, once the tutorial is over. */
  get powerAvailable(): boolean {
    return this.mode === 'play' && !this.tutorial && !this.ended;
  }

  /** The orb was tapped. */
  castPower(): boolean {
    if (!this.powerAvailable || !this.canAim() || !this.meter.full) return false;
    const school = services.settings.school;
    if (!this.powers.canCast(school)) {
      this.surprises.call('هدفی نیست…', this.hero.bowX, this.hero.bowY - 260, ['#ffffff', '#d8e0ff', '#8090c0'], 44);
      return false;
    }
    this.meter.spend();
    this.powersUsed++;
    return this.powers.cast(school);
  }

  private gainPower(kind: 'golden' | 'kill' | 'trickShot', x: number, y: number): void {
    if (!this.powerAvailable) return;
    const gained = this.meter.add(kind);
    if (gained <= 0) return;
    // The omen of the day and «چشمِ عقاب» may make every gain worth more.
    const mul = this.powerGainMul * this.blessingPowerMul;
    if (mul !== 1) this.meter.addRaw(gained * (mul - 1));
    const p = this.toScreen(x, y);
    this.hud.powerSpark(p.x, p.y);
  }

  /** A quake strike on an enemy: effects and the group feed (no combo: it isn't an arrow). */
  private powerHitEnemy(e: Enemy, damage: number, outcome: string): void {
    if (outcome === 'blocked' || outcome === 'pass') return;
    this.damageDealt += damage;
    this.numbers.spawn(e.hitX, e.hitY - e.hitR - 20, damage, false);
    this.fx.hitSparks(e.hitX, e.hitY, false, e.color);
    this.feedGroup(e.hitX, e.hitY, damage, false, outcome === 'kill');
    if (outcome === 'kill') {
      // A quake kill owes everything an arrow kill does: the golden imp's capture and elite drops
      // must not quietly disappear just because the power landed the last blow.
      this.gainPower('kill', e.hitX, e.hitY);
      this.creditEnemyKill(e);
    }
  }

  // ---------------------------------------------------------------- surprises

  private trackGoldenStreak(crit: boolean): void {
    if (!crit) {
      this.goldenStreak = 0;
      return;
    }
    this.goldenStreak++;
    this.moments.streak(this.goldenStreak);
    const F = BALANCE.surprises.flameBow;
    const need = this.flameBowStreak;
    if (FEEL.surprises.flameBow.enabled && this.goldenStreak >= need && !this.hero.flaming) {
      this.goldenStreak = 0;
      this.hero.flameBow(F.ms);
      this.surprises.flameBow();
    }
  }

  /** Rare: once a run at most, a golden imp dashes across during a wave. */
  private maybeGoldenImp(force = false): void {
    if (!FEEL.surprises.goldenImp.enabled || this.goldenImpDone || this.tutorial) return;
    if (!force && Math.random() >= BALANCE.surprises.goldenImp.chancePerWave) return;
    this.goldenImpDone = true;
    this.time.delayedCall(force ? 200 : 2500 + Math.random() * 3000, () => {
      if (this.defeated || this.won || this.mode !== 'play') return;
      const left = Math.random() < 0.5;
      const x = left ? ARENA.walls.left + 30 : ARENA.walls.right - 30;
      this.waves.spawnOne('imp', x, FEEL.surprises.goldenImp.y, { golden: true });
      this.surprises.call('دیو زرین!', DESIGN_W / 2, FEEL.surprises.goldenImp.y - 180, ['#fffbe0', '#ffd24a', '#c08010'], 64);
      services.audio.play('golden');
    });
  }

  private goldenImpCaught(e: Enemy): void {
    const G = BALANCE.surprises.goldenImp;
    const fx = this.fx;
    for (let i = 0; i < 3; i++) fx.coinBurst(e.bodyX + (i - 1) * 40, e.bodyY, 14);
    fx.sparkles(e.bodyX, e.bodyY);
    fx.goldenBurst(e.bodyX, e.bodyY);
    this.meter.fill();
    this.feedGroup(e.bodyX, e.bodyY, G.groupBonus, true, true, FEEL.surprises.goldenImp.coins);
    this.surprises.proclaim('دیو زرین به دام افتاد!');
    services.audio.play('victory');
    services.haptics.play('heavy');
  }

  private homaBlessing(): void {
    this.homaBlessed = true;
    this.meter.fill();
    this.hero.revive(FEEL.surprises.homa.auraMs * 0.35);
    this.surprises.proclaim('سایهٔ هما بر سرت افتاد!');
    services.audio.play('heartFill');
    services.haptics.play('heavy');
    const p = this.toScreen(this.hero.x, this.hero.y - 150);
    this.hud.powerSpark(p.x, p.y);
  }

  // ---------------------------------------------------------------- team moments

  /**
   * When teammate moments may interrupt (HUD toasts): never in the golden window or at full draw
   * (a pulse may open any moment), cutscenes, the finisher, the rescue or the volley; only after a
   * wait while aiming or with enemies close to the hero; otherwise now.
   */
  teamGate(): TeamGate {
    if (this.mode !== 'play' || this.tutorial?.quiet || this.powers.active || this.surprises.homaFlying) return 'blocked';
    if (this.defeated || this.won || this.finisher || this.flight || this.rescuing || this.volley.active) return 'blocked';
    const st = this.boss.brain.state;
    if (st === 'intro' || st === 'finisher') return 'blocked';
    const a = this.aim;
    if (a.charging && (a.state.phase === 'golden' || a.state.charge >= 1)) return 'blocked';
    if (a.charging) return 'busy';
    for (const e of this.waves.enemies) if (e.alive && e.y > ARENA.attackY - 260) return 'busy';
    return 'calm';
  }

  /** Surprise: the teammates' volley answers a crowded arena (see FEEL.volley). */
  private maybeVolley(dt: number): void {
    const V = FEEL.volley;
    if (!V.enabled || this.volleyCount >= V.maxPerRun || this.volley.active || this.tutorial || this.mode !== 'play') return;
    if (this.volleyCooldown > 0) this.volleyCooldown -= dt;
    if (this.runMs < V.firstAfterMs || this.volleyCooldown > 0 || this.teamGate() === 'blocked') return;
    let near = 0;
    let closing = false;
    for (const e of this.waves.enemies) {
      if (!e.alive) continue;
      if (e.y > V.dangerY) near++;
      if (e.y > V.lastHeartY) closing = true;
    }
    if (near < V.dangerCount && !(this.hearts === 1 && closing)) return;
    if (!this.volley.start(this.hud.volleyArchers())) return;
    this.volleyCount++;
    this.volleyCooldown = V.cooldownMs;
  }

  private lose(): void {
    this.defeated = true;
    this.happenings.calm();
    this.waves.stop();
    this.aim.cancel();
    this.aim.enabled = false;
    services.audio.stopDraw();
    services.audio.stopHum();
    this.timeCtl.slowMo(0.3, 900);
    this.time.delayedCall(800, () => {
      void this.finishRun(false);
    });
  }

  // ---------------------------------------------------------------- the end of the run

  /** Gathers the run, reports it, and hands the screen to the Result scene. */
  private async finishRun(won: boolean): Promise<void> {
    // Clear skies: no weather (or lightning scoring) over the result screen.
    this.happenings.calm();
    this.world.timeMul = 1;
    if (this.ended) return;
    this.ended = true;
    services.telegram.closingConfirmation(false);
    this.hud.endRun();
    const group = this.hud.group;
    const stats: RunStats = finalize({
      won,
      kills: this.kills,
      shots: this.shots,
      goldenShots: this.goldenShots,
      bestCombo: this.bestCombo,
      damageDealt: this.damageDealt,
      groupDamage: this.hud.groupDamage,
      heartsLost: this.heartsLost,
      heartsLeft: Math.max(0, this.hearts),
      rescued: this.rescueUsed,
      reachedBoss: this.reachedBoss,
    });
    let isNewBest = false;
    // The run's little bonuses (pots, elites) and the omen's score multiplier.
    if (this.bonusScore > 0) stats.score += this.bonusScore;
    const scoreMul = this.rules.scoreMul ?? 1;
    if (scoreMul !== 1) stats.score = Math.round(stats.score * scoreMul);
    if (!this.testRun) {
      try {
        const submitted = services.game.submitRun({
          score: stats.score, bestCombo: stats.bestCombo, crits: stats.goldenShots, shots: stats.shots, kills: stats.kills,
          damage: stats.groupDamage, stars: stats.stars, durationMs: Math.round(this.runMs), won,
        });
        // A slow or stalled network must never eat the Result screen: the run is local, the
        // submit is a bonus. Four seconds, then the screen opens without the best-score flag.
        const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000));
        const res = await Promise.race([submitted, timeout]);
        if (res) isNewBest = res.isNewBest;
      } catch (err) {
        console.warn('[run] submit failed', err);
      }
    }
    // The player may have left (or restarted) while the submit was in flight.
    if (!this.sys.isActive()) return;
    const members = (group?.members ?? []).map((m) => ({ name: m.name, color: avatarColor(m), avatar: avatarTex(this, m) }));
    // The era this victory opened (null on a replay or a direct ?era= entry).
    const unlockedEra = won && !this.testRun ? this.openNextEra() : null;
    const data: ResultData = {
      stats,
      heroName: services.telegram.userFirstName ?? 'پهلوان',
      groupName: group?.name ?? 'لشکر',
      groupHp: group?.hp ?? 0,
      groupHpMax: group?.hpMax ?? 1,
      members,
      isNewBest,
      epicLine: epicLineFor(stats),
      school: services.settings.school,
      homa: this.homaBlessed,
      omen: this.omen ? { name: this.omen.name, line: this.omen.line } : null,
      moment: this.moments.bestMoment(),
      blessings: this.blessingsTaken.flatMap((k) => {
        const b = BLESSINGS.find((x) => x.kind === k);
        return b ? [{ name: b.name, color: b.color }] : [];
      }),
      synergies: this.synergies.flatMap((id) => {
        const s = SYNERGIES.find((x) => x.id === id);
        return s ? [s.name] : [];
      }),
      era: this.era,
      unlockedEra,
      nextEra: unlockedEra?.playable ? unlockedEra : null,
      directEntry: isDirectEntry(),
      challenge: (() => {
        const p = readStartParam(services.telegram.startParam);
        return p?.kind === 'challenge' ? { name: p.name, score: p.score } : null;
      })(),
    };
    this.scene.launch('Result', data);
  }

  // ---------------------------------------------------------------- debug

  private buildDebug(pillars: ArenaCollider['pillars'], launch: { x: number; y: number }): void {
    this.debug = new DebugOverlay(this, {
      walls: this.collider.walls,
      lines: [{ y: ARENA.spawnY, color: 0xb35cd1 }, { y: ARENA.attackY, color: 0xff7a1c }],
      pillars,
      targets: this.targetsForDebug(),
      hero: { x: this.world.heroX, y: this.world.heroY, r: HERO.hitbox.r, bowX: launch.x, bowY: launch.y },
      arrows: (fn) => this.projectiles.forEachActive(fn),
      status: () => {
        const a = this.aim;
        const w = this.waves.info;
        const b = this.boss.brain;
        const phase = a.charging ? a.state.phase : a.cooldownLeft > 0 ? 'cooldown' : 'idle';
        return `charge ${(a.state.charge * 100).toFixed(0)}% ${phase}  held ${a.heldMs.toFixed(0)}ms\n` +
          `last shot: ${this.lastShot}  arrows: ${this.projectiles.activeCount}  timeScale: ${this.timeCtl.scale}\n` +
          `wave ${w.index + 1}/${w.total}  enemies ${this.waves.aliveCount} (+${this.waves.pending})  ` +
          `hearts ${this.hearts}  combo ${this.combo} (best ${this.bestCombo})\n` +
          `BOSS ${b.state.toUpperCase()}  hp ${b.hp}/${b.maxHp} (${(b.hpPct * 100).toFixed(0)}%)` +
          `${b.stunLeft > 0 ? `  stun ${(b.stunLeft / 1000).toFixed(1)}s` : ''}${b.retryLeft > 0 ? `  retry ${(b.retryLeft / 1000).toFixed(1)}s` : ''}\n` +
          `particles: ${this.fx.aliveCount} alive / ${this.fx.budget} budget  effects: ${services.settings.reducedEffects ? 'light' : 'full'}\n` +
          `power ${(this.meter.value * 100).toFixed(0)}% (${services.settings.school})  streak ${this.goldenStreak}  triple ${this.tripleShots}  omen ${this.omen?.name ?? '—'}\n` +
          'H: hurt  B: boss now  N: boss -15%  P: power full  G: golden imp  J: Homa  K: flame bow\n' +
          'O: next omen  T: سه‌تیر  U/V/Y: slinger/bomber/wraith  X: boulder';
      },
    });
    this.debug.onToggle = (on) => setPlaceholderLabels(this, Art.missing, on);
    const kb = this.input.keyboard;
    kb?.on('keydown-H', () => {
      if (this.debug.enabled) this.damageHero();
    });
    kb?.on('keydown-B', () => {
      if (!this.debug.enabled || this.boss.brain.state !== 'hidden') return;
      this.waves.stop();
      for (const e of this.waves.enemies) e.vanish();
      this.startBossIntro();
    });
    kb?.on('keydown-P', () => {
      if (this.debug.enabled) this.meter.fill();
    });
    kb?.on('keydown-G', () => {
      if (!this.debug.enabled) return;
      this.goldenImpDone = false;
      this.maybeGoldenImp(true);
    });
    kb?.on('keydown-J', () => {
      if (this.debug.enabled) this.surprises.flyHoma();
    });
    kb?.on('keydown-K', () => {
      if (this.debug.enabled) {
        this.hero.flameBow(BALANCE.surprises.flameBow.ms);
        this.surprises.flameBow();
      }
    });
    kb?.on('keydown-N', () => {
      if (!this.debug.enabled || !this.boss.brain.fighting) return;
      this.boss.brain.hit({ damage: Math.round(this.boss.brain.maxHp * 0.15), crit: true, gem: false });
      this.hud.setBossHp(this.boss.brain.hpPct);
    });
    // M6 debug: cycle the omen, grant سه‌تیر, summon the new types, drop a boulder.
    kb?.on('keydown-O', () => {
      if (!this.debug.enabled) return;
      const idx = this.omen ? OMENS.findIndex((o) => o.id === this.omen!.id) : -1;
      this.omen = OMENS[(idx + 1) % OMENS.length];
      this.applyOmen();
      if (this.omen) {
        const g = this.omen.grade;
        this.atmosphere.applyOmen(vGradientTex(this, 'ui_grad_omen', g.top, g.mid, g.bottom), g.alpha, 500);
      }
    });
    kb?.on('keydown-T', () => {
      if (!this.debug.enabled) return;
      this.tripleShots = Math.min(BALANCE.triple.max, this.tripleShots + BALANCE.triple.charges);
      this.hud.setTriple(this.tripleShots);
    });
    kb?.on('keydown-V', () => {
      if (!this.debug.enabled) return;
      this.waves.spawnOne('bomber', Phaser.Math.Between(ARENA.walls.left + 200, ARENA.walls.right - 200));
    });
    kb?.on('keydown-Y', () => {
      if (!this.debug.enabled) return;
      this.waves.spawnOne('wraith', Phaser.Math.Between(ARENA.walls.left + 200, ARENA.walls.right - 200));
    });
    kb?.on('keydown-U', () => {
      if (!this.debug.enabled) return;
      this.waves.spawnOne('slinger', Phaser.Math.Between(ARENA.walls.left + 200, ARENA.walls.right - 200));
    });
    kb?.on('keydown-X', () => {
      if (!this.debug.enabled) return;
      this.hazards.boulder(DESIGN_W / 2 - 170, 360, this.hero.x + Phaser.Math.Between(-120, 120), ARENA.hero.y - 40);
    });
    // Three fingers toggle the debug overlay; don't let them start a shot.
    this.input.on(Phaser.Input.Events.POINTER_DOWN, () => {
      if (this.input.manager.pointers.filter((p) => p.isDown).length >= 3) this.aim.cancel();
    });
  }

  /** Live view of every target's hit circle for the overlay (the array is kept up to date). */
  private targetsForDebug(): readonly Target[] {
    return this.allTargets();
  }
}
