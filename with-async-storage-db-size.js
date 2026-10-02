const { createRunOncePlugin, withGradleProperties } = require('@expo/config-plugins');

// redux-persist stores the whole offline cache (every conversation, message list
// and contact) as a single JSON blob in AsyncStorage's SQLite database (RKStorage).
// @react-native-async-storage/async-storage caps that database at 6 MB by default;
// once the blob approaches the cap every persist write fails with
// "database or disk is full (code 13 SQLITE_FULL)" and the cache stops updating.
// The library reads `AsyncStorage_db_size_in_MB` from the root project's Gradle
// properties (see its android/config.gradle getDatabaseSize()), so raising the
// property here is the supported override — SQLite still only grows the file on
// demand, the number is just the new ceiling.
const MARKER = 'with-async-storage-db-size';
const DB_SIZE_IN_MB = '64';

const withAsyncStorageDbSize = config =>
  withGradleProperties(config, cfg => {
    const existing = cfg.modResults.find(
      item => item.type === 'property' && item.key === 'AsyncStorage_db_size_in_MB',
    );
    if (existing) {
      existing.value = DB_SIZE_IN_MB;
      return cfg;
    }
    cfg.modResults.push({ type: 'comment', value: ` >>> ${MARKER} (default 6 MB) <<<` });
    cfg.modResults.push({ type: 'property', key: 'AsyncStorage_db_size_in_MB', value: DB_SIZE_IN_MB });
    return cfg;
  });

module.exports = createRunOncePlugin(withAsyncStorageDbSize, MARKER, '1.0.0');
