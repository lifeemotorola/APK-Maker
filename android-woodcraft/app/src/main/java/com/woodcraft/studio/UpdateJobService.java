package com.woodcraft.studio;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.util.Log;

import org.json.JSONObject;

/**
 * Periodic background check (every 30 minutes when a network is available,
 * survives reboots). Posts a notification when a newer WoodCraft Studio build has been
 * published, even while the app is closed.
 */
public class UpdateJobService extends JobService {

    @Override
    public boolean onStartJob(final JobParameters params) {
        if (!Updater.autoEnabled(this)) return false;
        new Thread(new Runnable() {
            @Override
            public void run() {
                boolean retry = false;
                try {
                    JSONObject r = Updater.check(UpdateJobService.this);
                    Updater.maybeNotify(UpdateJobService.this, r);
                } catch (Throwable t) {
                    Log.i(Updater.TAG, "background check failed: " + t.getMessage());
                    retry = false;
                }
                jobFinished(params, retry);
            }
        }, "woodcraft-update-job").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }
}
