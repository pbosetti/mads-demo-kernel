-- Statistics 3: correlation. Run it on an array of two numbers (pair): two
-- channels sharing a 0.15 Hz sine, each with its own noise. sig.cov keeps the
-- running mean vector, covariance and correlation matrices (cumulative).
accepts = "array"

local c = sig.cov()

function process(x, t)
  c:push(x)
  if c:count() < 3 then return nil end
  local r, k = c:corr(), c:cov()
  return { corr = r[1][2], cov = k[1][2], var_a = k[1][1], var_b = k[2][2] }
end
