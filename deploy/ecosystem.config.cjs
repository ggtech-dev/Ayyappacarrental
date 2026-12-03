// pm2 process file:  pm2 start deploy/ecosystem.config.cjs  &&  pm2 save  &&  pm2 startup
module.exports = {
  apps: [{
    name: 'ayyappa-car-rental',
    cwd: __dirname + '/../server',
    script: 'src/server.js',
    env: { NODE_ENV: 'production' },
    instances: 1,                 // keep 1: the 5-minute hold-expiry timer runs inside the process
    max_memory_restart: '400M',
    time: true,
  }],
};
