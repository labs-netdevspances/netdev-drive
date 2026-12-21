// PM2 process file for EC2.
//   pm2 start ecosystem.config.cjs
//   pm2 save && pm2 startup     # restart on reboot
module.exports = {
  apps: [
    {
      name: 'car-rental',
      script: 'src/server.js',
      // "max" runs one process per CPU core. Keep 1 while bookings are stored
      // in a local JSON file, so processes don't overwrite each other's data.
      instances: 1,
      exec_mode: 'fork',
      max_memory_restart: '300M',
      kill_timeout: 10000,
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
    },
  ],
};
