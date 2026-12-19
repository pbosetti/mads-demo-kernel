-- Linear algebra 3: online and batch regression. Run it on plant ([u, y],
-- y = a u + 0.5 + noise, with the gain a switching between 1 and 3 every
-- 10 s). sig.rls fits y = a u + b one sample at a time with the regressor
-- {u, 1}: lambda = 0.98 forgets with a memory of about 1/(1 - lambda) = 50
-- samples (1 s) and follows the switches; lambda = 1 never forgets and
-- settles on the average gain. Every 5 s sig.lstsq solves the same fit in
-- one go over the last 250 samples, and sig.svd of the regressor matrix
-- gives its condition number (largest / smallest singular value).
accepts = "array"

local fast = sig.rls{n = 2, lambda = 0.98}
local slow = sig.rls{n = 2, lambda = 1}
local N = 250
local A, d, k = {}, {}, 0
local held = {}

function process(x, t)
  if #x < 2 then return nil end
  local u, y = x[1], x[2]
  local _, e = fast:push({u, 1}, y)
  slow:push({u, 1}, y)
  k = k % N + 1
  A[k], d[k] = {u, 1}, y
  if #A == N and k == N then                   -- every N samples, the last N
    local w = sig.lstsq(A, d)
    local s = sig.svd(A).s
    held = { a_ls = w[1], b_ls = w[2], cond = s[1] / s[#s] }
    print(string.format("lstsq, last 5 s: a = %.3f, b = %.3f, cond = %.2f",
                        w[1], w[2], held.cond))
  end
  local wf, ws = fast:weights(), slow:weights()
  return { a = wf[1], b = wf[2], a_avg = ws[1], b_avg = ws[2], e = e,
           a_ls = held.a_ls, b_ls = held.b_ls, cond = held.cond }
end
