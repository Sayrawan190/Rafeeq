/** SQL: task `t` is due on `date`, a day of the week that is already the task's own. */
export const DUE = (date) => `(t.starts is null or case when t.repeats then t.starts <= ${date} else t.starts = ${date} end)`
