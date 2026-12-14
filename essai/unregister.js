navigator.serviceWorker?.getRegistration().then((r) => r?.scope.endsWith('/essai/') && r.unregister());
