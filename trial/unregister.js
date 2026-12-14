navigator.serviceWorker?.getRegistration().then((r) => r?.scope.endsWith('/trial/') && r.unregister());
