import { makeTestShop, removeTestShop } from '../../scripts/test-shop.mjs';

/** The sign-ins only live in this process. */
export default async function setup() {
  Object.assign(process.env, await makeTestShop());
  return () => removeTestShop();
}
