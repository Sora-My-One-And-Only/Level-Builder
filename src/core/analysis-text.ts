import { cleanLabel, getLang } from './i18n';

/**
 * geometry-analysis.ts 产出的判定文案（跳跃/视线状态、审计问题、节奏标签、设计定位预设）是中文。
 * 这里在显示层按固定句式翻译成当前语言，分析逻辑本身不用关心界面语言。
 * 每条：[匹配中文原文的正则, 英文, 日文]，替换串里可用 $1 $2 … 引用捕获组。
 */
type Rule = [RegExp, string, string];

const N = '([-\\d.]+)';

const RULES: Rule[] = [
  // 敌人索敌 / 玩家视野目标
  [/^.*视野发现目标.*$/, 'Spotted', '視認（発見）'],
  [/^.*听觉感知触发.*$/, 'Heard', '聴覚で察知'],
  [/^.*视野内但被 \[(.+?)\] 遮挡$/, 'In view, blocked by $1', '視野内だが「$1」に遮られている'],
  [/^.*未发觉.*$/, 'Undetected', '未発見'],
  [new RegExp(`^视野角度/距离外 \\(${N}m\\)$`), 'Out of view ($1m)', '視野外（$1m）'],
  [new RegExp(`^.*玩家视野直接可见 \\(${N}m\\)$`), 'Directly visible ($1m)', '直接視認できる（$1m）'],
  [new RegExp(`^.*玩家近身余光/听觉感知 \\(${N}m\\)$`), 'Peripheral / heard ($1m)', '周辺視野・聴覚で察知（$1m）'],
  [new RegExp(`^.*被「(.+?)」遮挡 \\(${N}m\\)$`), 'Blocked by $1 ($2m)', '「$1」に遮られている（$2m）'],

  // 跳跃判定
  [/^轨迹受阻.*$/, 'Blocked', '軌道が遮られている'],
  [/^跳跃弧线在中途 \[(.+?)\] 处发生碰撞或净空不足$/, 'Jump arc collides or lacks clearance at [$1]', 'ジャンプ軌道が [$1] で衝突またはクリアランス不足'],
  [/^安全可达.*$/, 'Reachable', '到達可能'],
  [new RegExp(`^目标 ${N}m ≤ 常规跳跃 ${N}m \\(极限助跑 ${N}m\\)$`), 'Target $1m ≤ normal jump $2m (max running $3m)', '目標 $1m ≤ 通常ジャンプ $2m（助走最大 $3m）'],
  [/^需助跑冲刺跳.*$/, 'Needs running jump', '助走ジャンプが必要'],
  [new RegExp(`^目标 ${N}m 处于助跑跳极限包络内 \\(当前最大可达 ${N}m\\)$`), 'Target $1m is within running-jump range (max $2m)', '目標 $1m は助走ジャンプの範囲内（最大 $2m）'],
  [/^需二段跳\/冲刺.*$/, 'Needs double jump / dash', '二段ジャンプ／ダッシュが必要'],
  [new RegExp(`^超出单跳极限 \\(${N}m\\)，需二段跳可达 \\(二段极限 ${N}m\\)$`), 'Beyond single-jump limit ($1m); reachable with double jump (max $2m)', '単発ジャンプの限界（$1m）を超過、二段ジャンプで到達可能（最大 $2m）'],
  [/^不可达.*$/, 'Unreachable', '到達不可'],
  [new RegExp(`^目标距离 ${N}m / 高差 ${N}m 超出当前角色最大跳跃能力 \\(单跳极限 ${N}m\\)$`), 'Distance $1m / height $2m exceeds the character jump ability (single-jump limit $3m)', '距離 $1m／高低差 $2m がキャラのジャンプ性能を超過（単発限界 $3m）'],

  // 审计问题
  [/^半身掩体高度偏离标准 \((.+)\)$/, 'Low cover height off standard ($1)', '腰高カバーの高さが基準外（$1）'],
  [new RegExp(`^当前高度 ${N}m，建议半身掩体高度约为 ${N}m$`), 'Height $1m; low cover should be about $2m', '現在の高さ $1m。腰高カバーは約 $2m を推奨'],
  [/^全身掩体高度不足 \((.+)\)$/, 'Full cover too low ($1)', '全身カバーの高さ不足（$1）'],
  [new RegExp(`^当前高度 ${N}m 低于全身掩体标准 ${N}m，站立角色头部可能暴露$`), 'Height $1m is below the full-cover standard $2m; a standing character\u2019s head may be exposed', '現在の高さ $1m は全身カバー基準 $2m 未満。立ち姿勢で頭が露出する可能性あり'],
  [/^斜坡\/楼梯角度过陡 \((.+)\)$/, 'Ramp / stairs too steep ($1)', 'スロープ／階段が急すぎる（$1）'],
  [new RegExp(`^坡度 ${N}° 超过角色最大爬坡角 ${N}°，角色将无法正常走上$`), 'Slope $1° exceeds the max walkable slope $2°; the character cannot walk up', '勾配 $1° が最大登坂角 $2° を超過。キャラが登れません'],
  [new RegExp(`^坡度 ${N}° 超过最大爬坡角 ${N}°$`), 'Slope $1° exceeds max $2°', '勾配 $1° が最大 $2° を超過'],
  [/^跳跃点不可达 \((.+)\)$/, 'Jump unreachable ($1)', 'ジャンプ到達不可（$1）'],
  [/^极限跳跃校验 \((.+)\)$/, 'Edge-of-range jump ($1)', '限界ジャンプの確認（$1）'],
  [/^开阔区域掩体密度较低$/, 'Low cover density in open areas', '開けたエリアのカバー密度が低い'],
  [new RegExp(`^可行走面积 ${N}㎡，但掩体总长仅 ${N}m$`), 'Walkable area $1㎡ but only $2m of cover', '歩行可能面積 $1㎡ に対しカバー総延長は $2m のみ'],

  // 节奏曲线评语
  [/^.*心流节奏均衡.*$/, 'Balanced pacing: clear rise and fall from intro to climax.', 'メリハリのあるペース配分：導入からクライマックスまで起伏が明確。'],
  [/^.*节奏曲线过于平缓.*$/, 'Pacing is too flat: add a high-threat fight, boss or tough jump to create a peak.', 'ペースが平坦すぎます：高脅威の戦闘・ボス・難しいジャンプで山場を作りましょう。'],
  [/^.*全程高压缺乏喘息区.*$/, 'Constant pressure with no breather: add a full-cover blind spot or checkpoint midway.', '常に高圧で休める場所がありません：途中に全身カバーの死角やチェックポイントを置きましょう。'],

  // 角色预设
  [/^第三人称战术射击.*$/, 'Third-person tactical shooter', 'TPS タクティカル'],
  [/^3D 平台跳跃.*$/, '3D platformer', '3D プラットフォーマー'],
  [/^第一人称潜行.*$/, 'First-person stealth', 'FPS ステルス'],
  [/^箱庭动作探索.*$/, 'Action exploration', '箱庭アクション'],
  [/^2D 横版平台动作.*$/, '2D side-scroller', '2D 横スクロール'],
  [/^2D 俯视角地牢.*$/, '2D top-down', '2D 見下ろし'],

  // 节奏曲线
  [/^探索推进$/, 'Exploration', '探索'],
  [/^安全起步.*$/, 'Intro', '導入'],
  [/^高潮交火.*$/, 'Climax', 'クライマックス'],
  [/^战术遭遇.*$/, 'Combat', '戦闘'],
  [/^喘息整备.*$/, 'Breather', '小休止'],

  // 设计定位预设标签
  [/^视线阻断.*$/, 'LOS Blocker', '視線遮断'],
  [/^视觉引导地标.*$/, 'Landmark', 'ランドマーク'],
  [/^安全喘息区.*$/, 'Safe Breather', '安全地帯'],
  [/^交叉火力区.*$/, 'Killzone', 'キルゾーン'],
  [/^侧翼包抄道.*$/, 'Flank Route', '側面ルート'],
  [/^跳跃能力校验.*$/, 'Jump Gate', 'ジャンプゲート'],
  [/^单向回环捷径.*$/, 'Shortcut', 'ショートカット'],
  [/^风险收益奖励.*$/, 'Risk-Reward', 'リスクとリワード'],
  [/^机关解谜核心.*$/, 'Mechanism', 'ギミック'],
];

/** 设计定位预设的默认备注（写进对象数据，按当前语言） */
const PRESET_NOTES: Record<string, [string, string]> = {
  '视线阻断': ['Deliberately breaks long-range fire or sight, forcing the player to reposition or change route.', '遠距離の射線や視界をあえて遮り、立ち位置や進行ルートの変更を促す。'],
  '视觉引导地标': ['A tall or bright visual anchor that draws the eye on entry and points the way.', '部屋に入った瞬間に目を引き、進む方向を示す高い・明るい目印。'],
  '安全喘息区': ['A safe blind spot to regroup before or after a fight and scout the next wave.', '戦闘前後に態勢を整え、次の敵を観察できる安全な死角。'],
  '交叉火力区': ['A high-risk core covered by enemies from several directions; encourages moving through quickly.', '複数方向から敵の視界に入る高リスク地帯。素早く通過させる。'],
  '侧翼包抄道': ['A secondary route for stealthy or mobile players to flank high ground or heavy fire.', '隠密・機動型のプレイヤーが高台や重火力を回り込むための副ルート。'],
  '跳跃能力校验': ['Platform gaps that test running or double jumps, acting as an ability gate or skill challenge.', '助走・二段ジャンプを試す足場間隔。能力ゲートや操作チャレンジになる。'],
  '单向回环捷径': ['A one-way door or lift, opened only from the far side, linking back to a save point.', '奥側からのみ開く一方通行の扉やリフト。セーブ地点へ戻る近道になる。'],
  '风险收益奖励': ['A dangerous side platform or guarded spot that rewards a hard challenge with rare loot.', '本筋を外れた危険な足場や守りの固い場所。高難度の見返りに貴重な報酬。'],
  '机关解谜核心': ['A switch or key that changes the level layout when used (raises a bridge, opens a gate).', '操作すると地形が変わる仕掛けや鍵（橋が上がる、門が開く など）。'],
};

/** 把分析模块产出的中文判定文案翻成当前界面语言 */
export function tx(text: string | undefined | null): string {
  if (!text) return '';
  const lang = getLang();
  if (lang === 'zh') return cleanLabel(text);
  for (const [re, en, ja] of RULES) {
    if (re.test(text)) return cleanLabel(text.replace(re, lang === 'en' ? en : ja));
  }
  return cleanLabel(text);
}

/** 画布上空间有限：中文取首段（原行为），其他语言用完整译文 */
export function txShort(text: string | undefined | null): string {
  if (!text) return '';
  return getLang() === 'zh' ? text.split(' ')[0] : tx(text);
}

/** 设计定位预设：显示名与默认备注 */
export function presetTagLabel(tag: string): string {
  return tx(tag);
}

export function presetTagNote(tag: string, zhNote: string): string {
  const lang = getLang();
  if (lang === 'zh') return zhNote;
  const key = Object.keys(PRESET_NOTES).find((k) => tag.startsWith(k));
  return key ? PRESET_NOTES[key][lang === 'en' ? 0 : 1] : zhNote;
}
