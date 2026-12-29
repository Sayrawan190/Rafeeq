import { TZ } from './util.js'

/** Weeks start on Saturday. */
export const weekOf = (day) => {
  const d = new Date(day)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 1) % 7))
  return d.toISOString().slice(0, 10)
}

/** What a finished page is worth in the weekly challenge. */
export const WORTH = { hifz: 4, tathbit: 2, review: 1 }
/** SQL: points of task `t`. */
export const POINTS = `(t.to_page - t.from_page + 1) * case t.kind when 'hifz' then ${WORTH.hifz} when 'tathbit' then ${WORTH.tathbit} else ${WORTH.review} end`
/** SQL: people $1 competes with, both having agreed, and since when. */
export const PAIRS = `(select a.rival_id, greatest(a.created_at, b.created_at) as since from rivals a join rivals b on b.user_id = a.rival_id and b.rival_id = a.user_id where a.user_id = $1)`
/** SQL: only work done since they agreed counts. */
export const COUNTS = `d.day >= (r.since at time zone '${TZ}')::date`

/** SQL: the score between $1 and each rival in week $2. */
export const SCORES = `select u.id, u.name, coalesce(sum(${POINTS}) filter (where t.user_id = $1), 0)::int as mine, coalesce(sum(${POINTS}) filter (where t.user_id = u.id), 0)::int as theirs
  from ${PAIRS} r join users u on u.id = r.rival_id left join (tasks t join task_done d on d.task_id = t.id and d.week = $2) on t.user_id in ($1, u.id) and ${COUNTS}
  group by u.id, u.name, r.since order by r.since desc`
