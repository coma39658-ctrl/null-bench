import { handleIdentityInstallationBindingGateway } from "./identity_installation_binding_caller_gateway_v1.js";

export default {
  async fetch(request, env) {
    return handleIdentityInstallationBindingGateway(request, env);
  }
};
