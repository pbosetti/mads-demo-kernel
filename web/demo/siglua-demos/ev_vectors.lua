-- Events & time 3: vectors. Run it on an array of three numbers (vec: a
-- vector turning about z at 0.1 Hz, with a slow z component). sig.norm is
-- its length; sig.dot its projection on the fixed axis a = (1, 0, 0);
-- sig.cross(a, v) is perpendicular to both, and atan2(|a x v|, a.v) is the
-- angle between them.
accepts = "array"

local a = {1, 0, 0}

function process(v, t)
  if #v ~= 3 then return nil end
  local d, c = sig.dot(a, v), sig.cross(a, v)
  return { norm = sig.norm(v), dot = d, cross_y = c[2], cross_z = c[3],
           angle_deg = math.deg(math.atan(sig.norm(c), d)) }
end
