#!/bin/bash
# EC2 user data for Amazon Linux 2023.
# Paste into "Advanced details → User data" when launching an instance
# (or into a Launch Template for an Auto Scaling group).
# Set REPO_URL to your fork of this app first.
set -euxo pipefail

REPO_URL="https://github.com/labs-netdevspances/netdev-drive.git"
APP_DIR=/opt/car-rental

dnf update -y
dnf install -y git nginx nodejs22 nodejs22-npm
alternatives --install /usr/bin/node node /usr/bin/node-22 100 || true
alternatives --install /usr/bin/npm npm /usr/bin/npm-22 100 || true
npm install -g pm2

git clone "$REPO_URL" "$APP_DIR"
cd "$APP_DIR"
npm ci --omit=dev
chown -R ec2-user:ec2-user "$APP_DIR"

cp deploy/nginx/car-rental.conf /etc/nginx/conf.d/car-rental.conf
systemctl enable --now nginx

sudo -u ec2-user bash -c "cd $APP_DIR && pm2 start ecosystem.config.cjs && pm2 save"
env PATH=$PATH:/usr/bin pm2 startup systemd -u ec2-user --hp /home/ec2-user
