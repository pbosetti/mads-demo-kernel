-- Spectral 1: which frequencies are in a number (tones: 3 Hz and 7.5 Hz in
-- noise, sampled at 50 Hz)? Every 16 samples: the amplitude spectrum of the
-- last 256 samples (sig.amp, Hann window: a sine of amplitude A reads about
-- A) and its peak (sig.peakfreq); sig.goertzel reads the 7.5 Hz bin alone, in
-- blocks of 100 samples (n*f/fs = 15, on a bin); sig.welch averages
-- periodograms of 128 samples into a power spectral density.
-- Plot spectrum (or psd) in an XY curve view.
accepts = "number"

local function num(v) if v == v then return v end end

local fs, n = 50, 256
local w  = dash.window(n)
local g  = sig.goertzel{f = 7.5, n = 100, fs = fs}
local wl = sig.welch{n = 128, fs = fs, alpha = 0.1}

function process(x, t)
  local a75 = g:push(x)
  wl:push(x)
  w:push(t, x)
  if not w:full() or w:count() % 16 ~= 0 then return nil end
  local s = sig.amp(w:values(), fs, "hann")
  local pf, pa = sig.peakfreq(s.f, s.amp)
  local out = { spectrum = { x = s.f, y = s.amp }, peak_f = pf, peak_amp = pa, goertzel_7_5 = num(a75) }
  local p = wl:get()
  if p then out.psd = { x = p.f, y = p.psd } end
  return out
end
