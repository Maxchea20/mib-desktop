// File: handlers/videoGeneration.mjs
//
// Orchestrates the full property video pipeline on the worker instead of
// in the browser tab: create project -> AI Director plan -> one Runway
// shot at a time -> assemble. Reuses the existing Next.js API routes so
// none of the Director prompt / Runway / FFmpeg logic is duplicated here.
//
// AUTH: MIB Desktop has no real login flow (its Supabase session is
// always anonymous), so this doesn't try to authenticate as a "user" at
// all. It sends a shared secret header instead - the worker is a trusted
// background service acting for the app's single owner, not a separate
// user needing its own session. See src/proxy.ts and src/lib/apiAuth.ts
// on the mib-v1 side for the matching check.

const API_BASE_URL = process.env.MIB_API_BASE_URL;
const WORKER_SECRET = process.env.MIB_WORKER_SECRET;

if (!API_BASE_URL) {
  console.warn(
    "MIB_API_BASE_URL is not set. videoGeneration handler will fail to reach the API."
  );
}

if (!WORKER_SECRET) {
  console.warn(
    "MIB_WORKER_SECRET is not set. API calls to protected routes will be rejected."
  );
}

function workerHeaders() {
  return {
    "Content-Type": "application/json",
    "x-mib-worker-secret": WORKER_SECRET,
  };
}

async function callApi(path, body) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: workerHeaders(),
    body: JSON.stringify(body),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || !data.success) {
    throw new Error(
      data.error || `Request to ${path} failed (${response.status}).`
    );
  }

  return data;
}

async function updateJobPayload(supabase, jobId, extra) {
  const { data: current, error: loadError } = await supabase
    .from("desktop_jobs")
    .select("payload")
    .eq("id", jobId)
    .single();

  if (loadError) {
    console.warn("VIDEO JOB: failed to load payload for update:", loadError.message);
    return;
  }

  const { error: updateError } = await supabase
    .from("desktop_jobs")
    .update({ payload: { ...(current?.payload || {}), ...extra } })
    .eq("id", jobId);

  if (updateError) {
    console.warn("VIDEO JOB: failed to update payload:", updateError.message);
  }
}

async function waitForShotCompletion(supabase, projectId, shotOrder, maxAttempts = 180) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const { data: shots, error } = await supabase
      .from("ai_videos")
      .select("*")
      .eq("project_id", projectId)
      .eq("video_type", "shot")
      .eq("shot_order", shotOrder);

    if (error) {
      console.warn("VIDEO JOB: shot status check failed:", error.message);
    } else {
      const shot = shots?.[0];

      if (shot?.status === "failed" || shot?.status === "cancelled") {
        throw new Error(shot.error_message || `Shot ${shotOrder} failed.`);
      }

      if (shot?.status === "completed" && shot.video_url) {
        return shot;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 5000));
  }

  throw new Error(`Shot ${shotOrder} timed out waiting for Runway.`);
}

export async function handleGeneratePropertyVideo(job, _accessToken, supabase) {
  const propertyId = job.payload?.property_id;
  const videoStyle = job.payload?.video_style || "ai_director";

  if (!propertyId) {
    throw new Error("generate_property_video job is missing payload.property_id.");
  }

  console.log("VIDEO JOB: loading property + photos for", propertyId);

  const { data: property, error: propertyError } = await supabase
    .from("properties")
    .select("*, property_photos(*)")
    .eq("id", propertyId)
    .single();

  if (propertyError) {
    throw new Error(`Could not load property #${propertyId}: ${propertyError.message}`);
  }

  const photos = (property.property_photos || [])
    .filter((p) => typeof p?.image_url === "string" && p.image_url.trim())
    .map((p, index) => ({ index, image_url: p.image_url }))
    .slice(0, 15);

  if (photos.length === 0) {
    throw new Error("This property has no usable photos.");
  }

  /* 1. AI DIRECTOR */
  console.log("VIDEO JOB: requesting Director plan...");

  const directorData = await callApi("/api/ai/video-director", {
    listing: {
      id: property.id,
      title: property.title,
      category: property.category,
      property_type:
        property.residential_type ||
        property.commercial_type ||
        property.industrial_property_type ||
        property.land_type ||
        "",
    },
    videoStyle,
    photos,
  });

  const plan = directorData.plan;
  const recommendations = plan.recommendations;

  console.log(`VIDEO JOB: Director planned ${recommendations.length} shots.`);

  /* 2. CREATE PROJECT */
  const { data: project, error: projectError } = await supabase
    .from("ai_video_projects")
    .insert({
      property_id: propertyId,
      status: "generating",
      clip_count: recommendations.length,
      final_video_url: null,
      completed_at: null,
      error_message: null,
    })
    .select()
    .single();

  if (projectError) {
    throw new Error(`Failed to create video project: ${projectError.message}`);
  }

  const projectId = project.id;

  console.log("VIDEO JOB: project created:", projectId);

  // Let the phone pick up the project ID as soon as it exists so it can
  // start watching ai_video_projects / ai_videos immediately.
  await updateJobPayload(supabase, job.id, { project_id: projectId });

  /* 3. GENERATE SHOTS ONE AT A TIME (Runway concurrency limit) */
  for (let i = 0; i < recommendations.length; i++) {
    const shot = recommendations[i];
    const photo = photos.find((p) => p.index === shot.photoIndex);

    if (!photo) {
      throw new Error(`Photo ${shot.photoIndex} could not be found.`);
    }

    console.log(`VIDEO JOB: submitting shot ${i + 1}/${recommendations.length}`);

    await callApi("/api/ai/property-video-studio", {
      propertyId,
      projectId,
      imageUrl: photo.image_url,
      photoIndex: shot.photoIndex,
      shotOrder: shot.shotOrder,
      videoStyle,
      director: shot,
    });

    await waitForShotCompletion(supabase, projectId, shot.shotOrder);

    console.log(`VIDEO JOB: shot ${i + 1}/${recommendations.length} completed.`);
  }

  /* 4. ASSEMBLE */
  console.log("VIDEO JOB: all shots complete, assembling...");

  const assembleData = await callApi("/api/ai/video-assemble", {
    projectId,
    editingPlan: plan.editingPlan,
  });

  console.log("VIDEO JOB: assembled:", assembleData.finalVideoUrl);

  return {
    projectId,
    finalVideoUrl: assembleData.finalVideoUrl,
  };
}
