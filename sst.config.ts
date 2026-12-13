/// <reference path="./.sst/platform/config.d.ts" />

// The production Aurora DSQL cluster id. Empty keeps the app on DATABASE_URL (Neon). Set,
// it grants the server function dsql:DbConnect on that cluster and switches the app to it.
const PRODUCTION_DSQL_CLUSTER_ID = "5juialyzixpnxydjk2txujwsui";

export default $config({
  app(input) {
    return {
      name: "yomi-sapo",
      removal: input?.stage === "production" ? "retain" : "remove",
      protect: ["production"].includes(input?.stage),
      home: "aws",
      providers: {
        aws: {
          region: "ap-northeast-1",
        },
      },
    };
  },
  async run() {
    // Use SSM parameters directly (easier to set via AWS CLI)
    const stage = $app.stage;
    const ssmPrefix = `${$app.name}-${stage}`;

    const geminiApiKey = await aws.ssm.getParameter({
      name: `${ssmPrefix}-GEMINI_API_KEY`,
      withDecryption: true,
    });
    const authPasswordHash = await aws.ssm.getParameter({
      name: `${ssmPrefix}-AUTH_PASSWORD_HASH`,
      withDecryption: true,
    });
    const databaseUrl = await aws.ssm.getParameter({
      name: `${ssmPrefix}-DATABASE_URL`,
      withDecryption: true,
    });
    const googleTranslateApiKey = await aws.ssm.getParameter({
      name: `${ssmPrefix}-GOOGLE_TRANSLATE_API_KEY`,
      withDecryption: true,
    });
    const googleTtsApiKey = await aws.ssm.getParameter({
      name: `${ssmPrefix}-GOOGLE_TTS_API_KEY`,
      withDecryption: true,
    });
    const sessionSecret = await aws.ssm.getParameter({
      name: `${ssmPrefix}-SESSION_SECRET`,
      withDecryption: true,
    });
    const glassesRelayToken = await aws.ssm.getParameter({
      name: `${ssmPrefix}-GLASSES_RELAY_TOKEN`,
      withDecryption: true,
    });

    const dsqlClusterId = stage === "production" ? PRODUCTION_DSQL_CLUSTER_ID : "";
    const { dsqlServerAccess } = await import("./infra/dsqlServerAccess");
    const dsqlAccess = dsqlClusterId
      ? dsqlServerAccess({
          clusterId: dsqlClusterId,
          region: (await aws.getRegion()).name,
          accountId: (await aws.getCallerIdentity()).accountId,
        })
      : undefined;

    // Audiobook recordings. Private: the app hands out short-lived presigned URLs
    // so a purchased recording is never reachable without a signed-in session.
    const narrationAudio = new sst.aws.Bucket("NarrationAudio");

    // Library cover art. Kept out of git because covers are copyrighted; served
    // through /api/covers so CloudFront caches them on the app's own domain.
    const bookCovers = new sst.aws.Bucket("BookCovers");

    // Illustrations and image metadata from inside the books. Separate from the
    // covers because these are not public artwork: /api/book-assets only serves
    // them to a signed-in reader, or to guests for the preview books.
    const bookImages = new sst.aws.Bucket("BookImages");

    // The Even G2 glasses link: the reader sends the sentence it reads, and the
    // glasses send taps and swipes back. One small DynamoDB item holds the state
    // a long-running server would keep in memory (see lib/glasses/relay).
    const glassesRelayState = new sst.aws.Dynamo("GlassesRelayState", {
      fields: { pk: "string" },
      primaryIndex: { hashKey: "pk" },
    });
    const glassesRelay = new sst.aws.ApiGatewayWebSocket("GlassesRelay", {
      domain:
        stage === "production"
          ? { name: "relay.yomi-sapo.click", path: "ws" }
          : undefined,
    });
    // The glasses app is packed with this address, so production keeps it stable
    // (and the /ws path the even-audiobook relay also uses) across redeploys.
    const glassesRelayUrl =
      stage === "production" ? "wss://relay.yomi-sapo.click/ws" : glassesRelay.url;
    const glassesRelayHandler = {
      handler: "lib/glasses/relay/handler.handler",
      memory: "256 MB" as const,
      link: [glassesRelayState, glassesRelay],
      environment: {
        GLASSES_RELAY_TOKEN: glassesRelayToken.value,
        GLASSES_RELAY_TABLE: glassesRelayState.name,
        GLASSES_RELAY_MANAGEMENT_ENDPOINT: glassesRelay.managementEndpoint,
      },
    };
    glassesRelay.route("$connect", glassesRelayHandler);
    glassesRelay.route("$disconnect", glassesRelayHandler);
    glassesRelay.route("$default", glassesRelayHandler);

    const web = new sst.aws.Nextjs("YomiSapo", {
      openNextVersion: "3.4.1",
      domain: stage === "production" ? "yomi-sapo.click" : undefined,
      link: [narrationAudio, bookCovers, bookImages],
      environment: {
        NARRATION_AUDIO_BUCKET: narrationAudio.name,
        BOOK_COVERS_BUCKET: bookCovers.name,
        BOOK_IMAGES_BUCKET: bookImages.name,
        GEMINI_API_KEY: geminiApiKey.value,
        AUTH_PASSWORD_HASH: authPasswordHash.value,
        DATABASE_URL: databaseUrl.value,
        POSTGRES_URL: databaseUrl.value,
        GOOGLE_TRANSLATE_API_KEY: googleTranslateApiKey.value,
        GOOGLE_TTS_API_KEY: googleTtsApiKey.value,
        SESSION_SECRET: sessionSecret.value,
        GLASSES_RELAY_URL: glassesRelayUrl,
        GLASSES_RELAY_TOKEN: glassesRelayToken.value,
        ...dsqlAccess?.environment,
      },
      ...(dsqlAccess ? { permissions: dsqlAccess.permissions } : {}),
      warm: 1,
    });

    // AWS now requires lambda:InvokeFunction as well as lambda:InvokeFunctionUrl
    // for function URLs created after its 2025 change; sst 3.9.37 grants only the
    // latter, so a fresh stack answers every request with 403. Its @pulumi/aws
    // (6.66.2) cannot scope this grant with invokedViaFunctionUrl. Debt: drop this
    // once sst is upgraded past sst#6571, which adds the scoped permission itself.
    // Under `sst dev` the app runs locally and no server function exists.
    if ($dev) return { url: web.url };
    const server = web.nodes.server;
    if (!server) throw new Error("sst Nextjs did not create a server function");
    new aws.lambda.Permission("YomiSapoServerPublicInvoke", {
      action: "lambda:InvokeFunction",
      function: server.apply((fn) => fn.nodes.function.name),
      principal: "*",
    });

    return {
      url: web.url,
      glassesRelayUrl,
    };
  },
});
