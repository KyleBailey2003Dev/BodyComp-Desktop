(() => {
  const exerciseData = {
    benchPress: {
      name: "Bench Press",
      description:
        "Grab a barbell or two dumbbells, lay flat on a bench, and press them up from your chest to the top.",
      image: "assets/Gifs/Dumbbell-Chest-Press.gif",
    },
    inclineBenchPress: {
      name: "Incline Bench Press",
      description:
        "Set the bench to a 45 degree incline and bench from there to target the upper pectorals more.",
      image: "assets/Gifs/Dumbbell-Incline-Press.gif",
    },
    declineBenchPress: {
      name: "Decline Bench Press",
      description:
        "Set the bench to a slight decline and bench from there to target the lower pectorals more.",
      image: "assets/Gifs/declinebench.gif",
    },
    pecFly: {
      name: "Pec Fly",
      description:
        "On the Pec Fly machine, grab the two handles and pull them together while keeping your arms straight and at chest level.",
      image: "assets/Gifs/machine-chest-fly.webp",
    },
    dips: {
      name: "Chest Dips",
      description:
        "Grab the two handles of a dip station and dip your body down until your chest reaches your hands.",
      image: "assets/Gifs/Dips.gif",
    },
    cableCrossover: {
      name: "Cable Crossover",
      description:
        "Grab the ends of two cable machines and pull them down together to your lower chest.",
      image: "assets/Gifs/Decline-Fly-Mistake-leaning-forward.webp",
    },
    pushUp: {
      name: "Push-Up",
      description:
        "Start in a high plank with your hands under your shoulders, lower your chest toward the floor, then press back up.",
      image: "assets/Gifs/47.gif",
    },
    dumbbellChestFly: {
      name: "Dumbbell Chest Fly",
      description:
        "Lie on a bench with dumbbells above your chest, lower them out to the sides with slightly bent elbows, then bring them together.",
      image: "assets/Gifs/Dumbbell-Chest-Fly.gif",
    },
    dumbbellPullover: {
      name: "Dumbbell Pullover",
      description:
        "Lie across or along a bench, hold one dumbbell above your chest, and lower it in an arc behind your head before returning.",
      image: "assets/Gifs/Dumbbell-Pullover.gif",
    },

    // Back Section

    seatedRow:{
      name: "Seated Row",
      description: "On a cable pulley or dedicated machine, grab the two handles with your thumbs facing out and pull with your elbows to your back.",
      image: "assets/Gifs/Seated-Cable-Row-gif.gif"
    },

    tBarRow: {
      name: "T-Bar Row",
      description: "On a dedicated machine, or landmine attachment, grab the weight and pull with your elbows while keeping your thumbs on the same side as your fingers. This workout primarily targets the rear deltoids.",
      image: "assets/Gifs/tbarrow.gif"
    },

    latPulldown: {
      name: "Lat Pulldown",
      description: "On a pulley or dedicated machine, grab the bar and pull down as if you were trying to put your elbows in your back pockets. This workout primarily targets the lats. Variations can be done with any style of grip.",
      image: "assets/Gifs/lat-pulldown-with-pronated-grip.gif"
    },

    krocRow: {
      name: "Kroc Row",
      description: "Popolarized by bodybuilder Matt Kroczaleski, this workout involves placing your non-working hand and knee on a flat bench, and pulling the weight up with a neutral grip from the floor. This workout primarily targets the rear deltoids and rhomboids.",
      image: "assets/Gifs/krocrow.gif"
    },

    facePull: {
      name: "Face Pull",
      description: "A cable-based workout that involves grabbing a rope attachment and pulling the rope back to your face with your arms. This muscle primarily targets the rear deltoids.",
      image: "assets/Gifs/face-pull.gif"
    },

    deadlift: {
      name: "Deadlift",
      description: "A foundational, free-weight workout that involves grabbing a barbell from the floor and pulling it up to your sides with your legs and lower back.",
      image: "assets/Gifs/Barbell_Sumo_Deadlift.gif"
    },

    backExtension:{
      name: "Back Extension",
      description: "On a dedicated machine or decline/incline bench, place your waist on the very edge and bring the rest of your body up with your lower back. Variations can be done while holding weight for more overload.",
      image: "assets/Gifs/back-extension-frontloaded.gif"
    },
    barbellRow: {
      name: "Barbell Row",
      description:
        "Hinge forward with a braced torso, pull the bar toward your lower chest or upper abdomen, then lower it with control.",
      image: "assets/Gifs/Barbell-Row.webp",
    },
    pullUp: {
      name: "Pull-Up",
      description:
        "Hang from a bar with an overhand grip and pull yourself up until your chin clears the bar, then lower with control.",
      image: "assets/Gifs/Pullup.gif",
    },
    straightArmPulldown: {
      name: "Straight-Arm Pulldown",
      description:
        "With a slight bend in your elbows, pull the cable attachment down toward your thighs while keeping your arms nearly straight.",
      image: "assets/Gifs/f3c6c61555639c1bb1a4b2c9c2c799c8.gif",
    },

    // Leg Section

    squat: {
      name: "Squat",
      description:
        "Stand with your feet about shoulder-width apart, bend your hips and knees to lower into a squat, then stand back up.",
      image: "assets/Gifs/squat.gif",
    },
    bulgarianSplitSquat: {
      name: "Bulgarian Split Squat",
      description:
        "Place your rear foot on a bench, lower into a split squat with your front leg, then press back up and switch sides.",
      image: "assets/Gifs/Bulgarian-split-squat-barbell.webp",
    },
    hackSquat: {
      name: "Hack Squat",
      description:
        "Position your back against the machine pad, lower by bending your knees, then press the platform back up without locking your knees.",
      image: "assets/Gifs/hack-squat-machine.gif",
    },
    legPress: {
      name: "Leg Press",
      description:
        "Sit in the leg press machine, lower the platform by bending your knees, then press it away while keeping your hips against the seat.",
      image: "assets/Gifs/leg-press.gif",
    },
    lunge: {
      name: "Lunge",
      description:
        "Step forward, lower until both knees are bent comfortably, then push through the front foot to return and switch sides.",
      image: "assets/Gifs/lunge.gif",
    },
    romanianDeadlift: {
      name: "Romanian Deadlift",
      description:
        "Hold the weight in front of your thighs, hinge at the hips with a slight knee bend, lower along your legs, then stand by driving your hips forward.",
      image: "assets/Gifs/Romanian-deadlift.gif",
    },
    legExtension: {
      name: "Leg Extension",
      description:
        "Sit in the leg-extension machine and straighten your knees to raise the pad, then lower it with control.",
      image: "assets/Gifs/leg-extension-seated.gif",
    },
    legCurl: {
      name: "Leg Curl",
      description:
        "Set up in the leg-curl machine and bend your knees to bring the pad toward you, then return slowly.",
      image: "assets/Gifs/leg-curl-seated.gif",
    },
    hipThrust: {
      name: "Hip Thrust",
      description:
        "Rest your upper back on a bench, place the weight over your hips, and drive your hips upward before lowering with control.",
      image: "assets/Gifs/hip thrust.gif",
    },
    standingCalfRaise: {
      name: "Standing Calf Raise",
      description:
        "Stand with the balls of your feet on a raised surface, lift your heels, pause at the top, then lower into a comfortable stretch.",
      image: "assets/Gifs/calf-raise-standing.webp",
    },

    // Arm Section

    barbellCurl: {
      name: "Barbell Curl",
      description:
        "Hold a barbell with an underhand grip, curl it toward your shoulders while keeping your elbows near your sides, then lower slowly.",
      image: "assets/Gifs/Barbell-biceps-curl.gif",
    },
    hammerCurl: {
      name: "Hammer Curl",
      description:
        "Hold dumbbells with your palms facing each other and curl them toward your shoulders while keeping your elbows near your sides.",
      image: "assets/Gifs/Hammer-curl.gif",
    },
    preacherCurl: {
      name: "Preacher Curl",
      description:
        "Rest your upper arms on a preacher bench, curl the bar toward your shoulders, then lower it without fully relaxing at the bottom.",
      image: "assets/Gifs/preacher-curl-barbell.gif",
    },
    cableCurl: {
      name: "Cable Curl",
      description:
        "Hold a low cable handle with an underhand grip and curl it toward your shoulders while keeping your elbows close to your sides.",
      image: "assets/Gifs/cable-curl-with-bar.webp",
    },
    concentrationCurl: {
      name: "Concentration Curl",
      description:
        "Sit and brace your upper arm against your inner thigh, curl the dumbbell toward your shoulder, then lower it with control.",
      image: "assets/Gifs/Concentration-curl.gif",
    },
    forearmCurl: {
      name: "Forearm Curl",
      description:
        "Rest your forearms on your thighs or a bench and curl your wrists through a comfortable range of motion.",
      image: "assets/Gifs/forearm curl.gif",
    },
    reverseCurl: {
      name: "Reverse Curl",
      description:
        "Hold a bar with an overhand grip and curl it toward your shoulders while keeping your elbows close to your sides.",
      image: "assets/Gifs/reverse curl.gif",
    },
    closeGripBenchPress: {
      name: "Close-Grip Bench Press",
      description:
        "Lie on a bench and press the bar with your hands slightly closer than shoulder-width, keeping your elbows controlled.",
      image: "assets/Gifs/Close-grip-bench-press.gif",
    },
    tricepsPushdown: {
      name: "Triceps Pushdown",
      description:
        "With your elbows tucked by your sides, press the cable handle down until your arms are extended, then return slowly.",
      image: "assets/Gifs/triceps-pushdown-with-straight-handle.gif",
    },
    overheadTricepsExtension: {
      name: "Overhead Triceps Extension",
      description:
        "Hold a cable or weight overhead with your elbows bent, then extend your arms while keeping your upper arms steady.",
      image: "assets/Gifs/overhead-tricep-extension-lower-position.webp",
    },
    skullCrusher: {
      name: "Skull Crusher",
      description:
        "Lie on a bench holding a bar or dumbbells above your shoulders, bend your elbows to lower the weight, then extend your arms.",
      image: "assets/Gifs/skullcrusher.gif",
    },
    tricepsDip: {
      name: "Triceps Dip",
      description:
        "Support yourself on parallel bars, bend your elbows to lower your body, then press back up while keeping your torso relatively upright.",
      image: "assets/Gifs/tricep dip.gif",
    },

    // Shoulder Section

    overheadPressButton: {
      name: "Overhead Press",
      description:
        "Press a barbell or dumbbells straight overhead from your shoulder.",
      image: "assets/Gifs/Dumbbell-Shoulder-Press.gif",
    },
    lateralRaiseButton: {
      name: "Lateral Raise",
      description:
        "Grab two dumbbells in each hand and raise your arms out straight and to the sides.",
      image: "assets/Gifs/Dumbbell-Lateral-Raise.gif",
    },
    cableLateralRaise: {
      name: "Cable Lateral Raise",
      description:
        "Stand beside a low cable, hold the handle with the outside hand, and raise your arm out to the side to about shoulder height.",
      image: "assets/Gifs/cable-lateral-raise.webp",
    },
    rearDeltFly: {
      name: "Rear Delt Fly",
      description:
        "A reversed version of the Pec Fly machine that involves using the Rear Deltoid Muscles.",
      image: "assets/Gifs/reverse-machine-fly.webp",
    },
    frontRaiseButton: {
      name: "Front Raise",
      description:
        "Grab two dumbbells in each hand and bring them to shoulder level while keeping your arms straight in front of you.",
      image: "assets/Gifs/Dumbbell-Front-Raise-GIF.gif",
    },
    arnoldPressButton: {
      name: "Arnold Press",
      description:
        "Invented by legendary bodybuilder Arnold Schwarzenegger, this exercise involves a traditional overhead press while rotating the wrists.",
      image: "assets/Gifs/arnold-press.gif",
    },
    shrugsButton: {
      name: "Shrugs",
      description:
        "Grab two dumbbells in each hand and keep your arms by your side while shrugging your shoulders up. This workout primary targets the Trapezius.",
      image: "assets/Gifs/shrugs.webp",
    },

    // Core Section

    crunch: {
      name: "Crunch",
      description:
        "Lie on your back with knees bent, brace your abdomen, and lift your shoulders slightly from the floor before lowering.",
      image: "assets/Gifs/crunch.gif",
    },
    hangingLegRaise: {
      name: "Hanging Leg Raise",
      description:
        "Hang from a bar and raise your legs in front of you with control, then lower them without swinging.",
      image: "assets/Gifs/hanging-leg-raise.webp",
    },
    plank: {
      name: "Plank",
      description:
        "Support your body on your forearms and toes, keep your body in a straight line, and brace your abdomen.",
      image: "assets/Gifs/plank.gif",
    },
    sitUp: {
      name: "Sit-Up",
      description:
        "Lie on your back with knees bent, brace your abdomen, and raise your torso toward your thighs before lowering.",
      image: "assets/Gifs/sit up.gif",
    },
  };

  const exerciseButtons = document.querySelectorAll(".exercise-toggle-button");
  const modal = document.getElementById("exerciseModal"); // Matches HTML id="exerciseModal"
  const exerciseDetails = document.getElementById("exercise-details");
  const closeButton = document.getElementById("close-button");

  function openExerciseDetails(exercise) {
    if (!exercise) return;

    exerciseDetails.innerHTML = `
      <h2>${exercise.name}</h2>
      <p>${exercise.description}</p>
      <img src="${exercise.image}" alt="${exercise.name}" style="max-width: 100%; height: auto;" />
    `;
    modal.showModal();
  }

  exerciseButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const selectedExercise = exerciseData[button.id];
      openExerciseDetails(selectedExercise);
    });
  });

  closeButton.addEventListener("click", () => {
    modal.close();
  });

  modal.addEventListener("click", (e) => {
    if (e.target === modal) {
      modal.close();
    }
  });
})();
