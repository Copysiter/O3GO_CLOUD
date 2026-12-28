'use strict';

// ws-scrcpy-web passes only a port to server.listen(), which makes Node listen
// on every interface. cloudphones is exposed solely through the SSH tunnel,
// like its panel (panel.py binds to 127.0.0.1). Below, only the configured
// listening port is pinned to loopback; Node's other sockets are untouched.
const net = require('node:net');
const port = Number(process.env.WS_SCRCPY_BIND_PORT || 8000);
const listen = net.Server.prototype.listen;

net.Server.prototype.listen = function (...args) {
  if (typeof args[0] === 'number' && args[0] === port) {
    return listen.call(this, args[0], '127.0.0.1', ...args.slice(1));
  }
  return listen.apply(this, args);
};
