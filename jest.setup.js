jest.mock('react-native-ble-plx', () => {
  class DummySubscription {
    remove() {}
  }

  class DummyDevice {
    constructor(id = 'dummy') {
      this.id = id;
      this.name = 'TRACKSTAR_XIAO';
      this.localName = 'TRACKSTAR_XIAO';
    }

    async discoverAllServicesAndCharacteristics() {
      return this;
    }

    async services() {
      return [];
    }

    onDisconnected() {
      return new DummySubscription();
    }

    monitorCharacteristicForService() {
      return new DummySubscription();
    }

    async cancelConnection() {}

    async writeCharacteristicWithoutResponseForService() {}

    async writeCharacteristicWithResponseForService() {}
  }

  class BleManager {
    async state() {
      return 'PoweredOn';
    }

    onStateChange() {
      return new DummySubscription();
    }

    startDeviceScan(_uuids, _options, _listener) {}

    stopDeviceScan() {}

    async connectToDevice(id) {
      return new DummyDevice(id);
    }

    async cancelDeviceConnection() {}
  }

  return {
    BleManager,
  };
});

jest.mock('react-native-fs', () => {
  const mem = { files: {} };
  return {
    DocumentDirectoryPath: '/mock-docs',
    exists: async (path) => Object.prototype.hasOwnProperty.call(mem.files, path),
    readFile: async (path) => mem.files[path] ?? '',
    writeFile: async (path, contents) => {
      mem.files[path] = contents;
    },
    moveFile: async (src, dst) => {
      mem.files[dst] = mem.files[src];
      delete mem.files[src];
    },
    unlink: async (path) => {
      delete mem.files[path];
    },
  };
});
