const config = require('./config');
const { openDatabase } = require('./db');
const { createApp } = require('./app');

const db = openDatabase(config.dbPath, config.bcryptRounds);
createApp(db, config).listen(config.port, config.host, () => {
  console.log('Global Hospitals running at http://' + config.host + ':' + config.port);
});
