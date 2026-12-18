-- Three-phase 3: a power-quality meter. Run it on vi. sig.grid resamples
-- every cycle (0.5 s here) at 128 points and reports RMS per phase,
-- frequency, THD (the 4% 5th harmonic), unbalance, power and power factor.
-- With vnom (the nominal RMS, 1/sqrt 2 here) it also detects sags, swells and
-- interruptions (IEC 61000-4-30): each sag of phase b is printed below the
-- run in the Scripts tab when it ends, and counted in events.
accepts = "array"

local function num(v) if v == v then return v end end

local g = sig.grid{fs = 50, f0 = 2, currents = true, harmonics = 11, hwin = 4,
                   bw = 0.5, vnom = 1 / math.sqrt(2)}
local events = 0

function process(x, t)
  if #x < 6 or not g:push(x, t) then return nil end
  local r = g:get()
  if not r then return nil end
  for _, e in ipairs(g:events()) do
    events = events + 1
    print(string.format("%s on %s: %.2f s, down to %.0f%%", e.type, e.phases, e.duration, 100 * e.extreme))
  end
  return { f = r.f, v_rms = r.v_rms, v_thd = r.v_thd, v_unb = num(r.v_unb),
           p_tot = r.p_tot, q_tot = r.q_tot, pf_tot = num(r.pf_tot),
           locked = r.locked and 1 or 0, events = events }
end
