/*
  _
 | |    _____      ___ __   __ _ ___ ___
 | |   / _ \ \ /\ / / '_ \ / _` / __/ __|
 | |__| (_) \ V  V /| |_) | (_| \__ \__ \
 |_____\___/ \_/\_/ | .__/ \__,_|___/___/
                    |_|
A Filter plugin for the MADS in-browser demo.

It reads the numeric fields of an input map (by default the "signals" map
published by signals.plugin), runs each one through a first-order low-pass
filter, and publishes the raw and the filtered values side by side, so that
the dashboard can overlay them:

  {"raw": {"temperature": 26.3, ...},
   "filtered": {"temperature": 25.9, ...},
   "t": 12.34, "cutoff": 0.5}

Settings ([lowpass] section of mads.ini):
  input  = "signals"  # key of the map to filter; "" = top-level fields
  cutoff = 0.5        # cut-off frequency in Hz
  fields = []         # names to filter; empty = every numeric field
*/
#include <filter.hpp>
#include <nlohmann/json.hpp>
#include <pugg/Kernel.h>

#include <cmath>
#include <map>
#include <set>

#ifndef PLUGIN_NAME
#define PLUGIN_NAME "lowpass"
#endif

using namespace std;
using json = nlohmann::json;

class Lowpass : public Filter<json, json> {
public:
  using Filter::Filter;

  string kind() override { return PLUGIN_NAME; }

  return_type load_data(json const &input, string topic = "",
                        vector<unsigned char> const *blob = nullptr) override {
    const json *src = &input;
    if (!_input_key.empty()) {
      auto it = input.find(_input_key);
      if (it == input.end() || !it->is_object()) {
        _error = "input has no \"" + _input_key + "\" map";
        return return_type::retry;
      }
      src = &*it;
    }

    // Time step: from the producer's "t" when it carries one, else from its
    // sample rate, else assume 10 ms.
    double dt = 0.01;
    if (input.contains("t") && input["t"].is_number()) {
      double t = input["t"].get<double>();
      if (!isnan(_last_t) && t > _last_t) dt = t - _last_t;
      _last_t = t;
      _t = t;
    } else if (input.contains("sample_rate") &&
               input["sample_rate"].is_number() &&
               input["sample_rate"].get<double>() > 0) {
      dt = 1.0 / input["sample_rate"].get<double>();
      _t += dt;
    } else {
      _t += dt;
    }
    // Discrete first-order low-pass: y += a (x - y), a = dt / (dt + RC)
    const double rc = 1.0 / (2.0 * M_PI * _cutoff);
    const double a = dt / (dt + rc);

    _raw = json::object();
    for (auto const &[name, value] : src->items()) {
      if (!value.is_number()) continue;
      if (!_fields.empty() && !_fields.count(name)) continue;
      double x = value.get<double>();
      auto st = _state.find(name);
      if (st == _state.end())
        st = _state.emplace(name, x).first; // start on the first sample
      else
        st->second += a * (x - st->second);
      _raw[name] = x;
    }
    if (_raw.empty()) {
      _error = "no numeric fields to filter";
      return return_type::retry;
    }
    return return_type::success;
  }

  return_type process(json &out, vector<unsigned char> *blob = nullptr) override {
    out.clear();
    out["raw"] = _raw;
    json filtered = json::object();
    for (auto const &[name, _] : _raw.items()) filtered[name] = _state[name];
    out["filtered"] = filtered;
    out["t"] = _t;
    out["cutoff"] = _cutoff;
    if (!_agent_id.empty()) out["agent_id"] = _agent_id;
    return return_type::success;
  }

  void set_params(const json &params) override {
    Filter::set_params(params);
    _params["input"] = "signals";
    _params["cutoff"] = 0.5;
    _params["fields"] = json::array();
    _params.merge_patch(params);
    _input_key = _params["input"].get<string>();
    _cutoff = _params["cutoff"].get<double>();
    if (!(_cutoff > 0)) _cutoff = 0.5;
    _fields.clear();
    for (auto const &f : _params["fields"]) _fields.insert(f.get<string>());
  }

  map<string, string> info() override {
    return {{"input", _input_key.empty() ? "(top level)" : _input_key},
            {"cutoff", to_string(_cutoff) + " Hz"},
            {"fields", _fields.empty() ? "all numeric" : to_string(_fields.size())}};
  }

private:
  string _input_key = "signals";
  double _cutoff = 0.5;
  set<string> _fields;
  map<string, double> _state;
  json _raw = json::object();
  double _last_t = NAN;
  double _t = 0.0;
};

MADS_REGISTER_PLUGINS(Lowpass);

// Stand-alone test: ./lowpass feeds a noisy sine and prints the last output
int main(int argc, char const *argv[]) {
  Lowpass plugin;
  plugin.set_params({{"cutoff", 1.0}});
  json out;
  for (int i = 0; i < 200; i++) {
    double t = i * 0.01;
    json in = {{"t", t},
               {"signals", {{"x", sin(2 * M_PI * 0.5 * t) + (i % 2 ? 0.2 : -0.2)}}}};
    plugin.load_data(in);
    plugin.process(out);
  }
  cout << out.dump(2) << endl;
  return 0;
}
