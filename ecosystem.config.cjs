// PM2 process file for EC2.
//   pm2 start ecosystem.config.cjs
//   pm2 save && pm2 startup     # restart on reboot
module.exports = {
  apps: [
    {
      name: 'car-rental',
      script: 'src/server.js',
      // With the JSON file store, keep ONE process (they would overwrite each
      // other's file). With PostgreSQL (DATABASE_URL set) you can use
      // instances: 'max' and exec_mode: 'cluster' for one process per CPU core.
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
