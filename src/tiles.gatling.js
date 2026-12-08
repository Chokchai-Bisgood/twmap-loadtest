// One user, one map session, twice: "cold" (think 3–5 s, PostGIS builds the tiles) then "warm"
// (think 0.5 s, replayed within the gateway's 60 s tile cache). Each step's tiles go out together.
import { atOnceUsers, scenario, simulation, exec, pause } from "@gatling.io/core";
import { http, status } from "@gatling.io/http";

const Files = Java.type("java.nio.file.Files");
const Paths = Java.type("java.nio.file.Paths");
const session = JSON.parse(Files.readString(Paths.get(".local/session.json")));

const step = (pass, s) => {
  const [first, ...rest] = s.tiles.map((url, i) =>
    http(`${pass} ${s.name}`).get(url).check(status().in(200, 204)),
  );
  return first ? exec(rest.length ? first.resources(...rest) : first) : exec((session) => session);
};

const pass = (name, thinkMin, thinkMax) =>
  session.steps.flatMap((s) => [step(name, s), thinkMax >= 1 ? pause(thinkMin, thinkMax) : pause({ amount: 500, unit: "milliseconds" })]);

const map = scenario("map session").exec(...pass("cold", 3, 5), ...pass("warm", 0, 0));

export default simulation((setUp) => {
  setUp(map.injectOpen(atOnceUsers(1))).protocols(
    http
      .baseUrl(session.baseUrl)
      .header("Cookie", session.cookie)
      .acceptEncodingHeader("gzip, deflate, br")
      .maxConnectionsPerHost(6) // a browser's HTTP/1.1 limit per host
      .disableCaching(), // prep.mjs already drops tiles a browser would keep; the warm pass must reach the gateway
  );
});
