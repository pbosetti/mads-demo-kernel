-- Linear algebra 4: adaptive noise cancellation. Run it on anc ([primary,
-- reference]). The primary sensor reads a slow triangle plus a 5 Hz hum and
-- its 3rd harmonic, reaching it through an unknown path; the reference
-- sensor reads the hum at its source. sig.lms feeds the reference through
-- an 8-tap delay line and adapts the taps until they mimic the path: its
-- prediction yhat is the hum as the primary sees it, and the error
-- e = primary - yhat is the cleaned signal (in about 10 s). A larger mu
-- converges faster and leaves more residual hum; a smaller one is slower.
accepts = "array"

local lms = sig.lms{n = 8, mu = 0.05}

function process(x, t)
  if #x < 2 then return nil end
  local hum, cleaned = lms:push(x[2], x[1])
  local w, e2 = lms:weights(), 0
  for i = 1, #w do e2 = e2 + w[i] * w[i] end
  return { cleaned = cleaned, hum = hum, wnorm = math.sqrt(e2) }
end
