export async function loginUser(username, password) {
  return { token: `${username}-${Date.now()}` }
}
